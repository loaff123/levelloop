"""Independent verification by SVD refits, explicit cuts and all endpoint pairs.

Run python -B oracle.py from the source directory. No code from the planner
is used to obtain the expected values. NumPy needs only small dense arrays.
"""
import csv
from copy import deepcopy
from itertools import combinations
import json
from math import isfinite
import os
from pathlib import Path
from random import Random
import subprocess
import sys

os.environ['OPENBLAS_NUM_THREADS'] = '1'
os.environ['OMP_NUM_THREADS'] = '1'
import numpy as np

ROOT = Path(__file__).resolve().parent
SEED = 709137
ATOL = {'mm': 1e-5, 'se': 1e-7, 'afterSE': 1e-7, 'residual': 1e-5, 'deleted': 1e-5}
BUDGETS = (0, 1000, 3000, 6000, 12000)


def inputs():
    for name in ('river', 'keys'):
        with (ROOT / 'examples' / (name + '.csv')).open(encoding='ascii') as f:
            edges = [dict(e, m=int(e['m']), mm=float(e['mm'])) for e in csv.DictReader(f)]
        yield name, edges, BUDGETS
    rng = Random(SEED)
    for serial in range(250):
        n = rng.randint(2, 10)
        pairs = [(v, rng.randrange(v)) for v in range(1, n)]
        pairs.extend(rng.sample(range(n), 2) for _ in range(serial % (n + 1)))
        rng.shuffle(pairs)
        edges = []
        for i, (u, v) in enumerate(pairs):
            if rng.randrange(2):
                u, v = v, u
            m = rng.choice((500, 500, 1000)) if serial % 3 == 0 else rng.randint(20, 4000)
            edges.append({'id': f'R{i:03}', 'from': f'S{u:02}', 'to': f'S{v:02}',
                          'mm': rng.randint(-200000, 200000) / 100, 'm': m})
        yield f'seed-{serial}', edges, (rng.randint(1, 12000),)


def component(n, links, skip):
    # Omit exactly one occurrence, even if a reverse run also exists.
    seen = {0}
    while True:
        prev = len(seen)
        for i, (a, b) in enumerate(links):
            if i != skip and (a in seen or b in seen):
                seen.update((a, b))
        if len(seen) == prev or len(seen) == n:
            return seen


def reference(edges):
    ids = sorted({e[k] for e in edges for k in ('from', 'to')})
    n = len(ids)
    links = [(ids.index(e['from']), ids.index(e['to'])) for e in edges]
    design = np.zeros((len(edges), n))
    distance = np.full((n, n), np.inf)
    np.fill_diagonal(distance, 0)
    for i, (a, b) in enumerate(links):
        design[i, a], design[i, b] = -1, 1
        distance[a, b] = distance[b, a] = min(distance[a, b], edges[i]['m'])
    for k in range(n):
        distance = np.minimum(distance, distance[:, k, None] + distance[None, k, :])
    y = np.array([e['mm'] for e in edges])
    sigma = np.sqrt([e['m'] / 1000 for e in edges])
    x = design[:, 1:] / sigma[:, None]
    z = y / sigma
    fit, _, rank, _ = np.linalg.lstsq(x, z, rcond=None)
    if rank != n - 1:
        raise ValueError('expected connected graph')
    heights = np.r_[0, fit]
    # Unit covariance after whitening. An estimator row has variance ||row||².
    se = np.r_[0, np.linalg.norm(np.linalg.pinv(x), axis=1)]
    stations = [dict(id=k, mm=float(v), se=float(s)) for k, v, s in zip(ids, heights, se)]
    residual = y - design @ heights
    cuts, rows = [], []
    for i, e in enumerate(edges):
        keep = np.arange(len(edges)) != i
        h, _, rank, _ = np.linalg.lstsq(x[keep], z[keep], rcond=None)
        side = component(n, links, i)
        if (rank < n - 1) != (len(side) < n):
            raise ArithmeticError('numerical rank and connectivity disagree')
        deleted = None
        if len(side) < n:
            cuts.append(i)
        else:
            deleted = float(y[i] - design[i, 1:] @ h)
        rows.append(dict(id=e['id'], residual=float(residual[i]), deleted=deleted))

    # Insert each possible aggregate observation, then remove original bridge
    # rows one at a time and recompute connectivity. Brute force is affordable
    # here. Adding a link can never disconnect a previously connected graph.
    options = []
    for a, b in combinations(range(n), 2):
        trial = links + [(a, b)]
        gain = sum(len(component(n, trial, i)) == n for i in cuts)
        options.append((-gain, int(distance[a, b]), ids[a], ids[b]))

    def at(budget):
        forecast = stations
        best = min((o for o in options if o[1] <= budget and o[0] < 0), default=None)
        choice = None
        if best:
            score, cost, a, b = best
            choice = {'from': a, 'to': b, 'm': cost, 'gain': -score}
            # Add an independent observation to the design and recompute SE
            # from scratch. No observed height is needed for this forecast.
            new_row = np.zeros(n)
            new_row[ids.index(a)], new_row[ids.index(b)] = -1, 1
            enlarged = np.vstack((x, new_row[1:] / np.sqrt(cost / 1000)))
            post = np.r_[0, np.linalg.norm(np.linalg.pinv(enlarged), axis=1)]
            forecast = [dict(s, afterSE=float(v)) for s, v in zip(stations, post)]
        return dict(stations=forecast, rows=rows, choice=choice)
    return at


def compare(ref, answer):
    worst = dict.fromkeys(ATOL, 0.0)
    if not isinstance(answer, dict) or 'choice' not in answer:
        raise ValueError('malformed result')
    choice = answer['choice']
    if ref['choice'] is None:
        if choice is not None:
            raise ValueError('no positive gain possible')
    elif (not isinstance(choice, dict) or
          any(type(choice.get(k)) is not type(v) or choice[k] != v
              for k, v in ref['choice'].items())):
        raise ValueError(f"route expected {ref['choice']}, got {choice}")
    for group in ('stations', 'rows'):
        records = answer.get(group)
        if not isinstance(records, list) or len(records) != len(ref[group]):
            raise ValueError(f'wrong {group} length')
        actual = {r['id']: r for r in records}
        for record in ref[group]:
            key = record['id']
            for col, target in record.items():
                if col == 'id':
                    continue
                if key not in actual or col not in actual[key]:
                    raise ValueError(f'missing {key}.{col}')
                value = actual[key][col]
                if target is None and value is None:
                    continue
                if target is None or type(value) not in (int, float) or not isfinite(value):
                    raise ValueError(f'invalid {key}.{col}')
                diff = abs(value - target)
                if diff > ATOL[col]:
                    raise ValueError(f'{key}.{col} expected {target}, got {value}')
                worst[col] = max(worst[col], diff)
    return worst


def controls():
    # Two disagreeing runs, a spur, and a tie in the cost of rerunning one link.
    edges = [{'id': str(i), 'from': a, 'to': b, 'mm': v, 'm': 1000}
             for i, (a, b, v) in enumerate([('A', 'B', 6), ('B', 'A', -2),
                                            ('B', 'C', 7), ('C', 'D', 1)])]
    ref = reference(edges)(1000)
    hand = dict(stations=[dict(id=k, mm=h, se=s**0.5)
                          for k, h, s in zip('ABCD', [0,4,11,12], [0,.5,1.5,2.5])],
                rows=[dict(id=str(i), residual=r, deleted=d)
                      for i, (r, d) in enumerate([(2,4),(2,4),(0,None),(0,None)])],
                choice={'from':'B', 'to':'C', 'gain':1, 'm':1000})
    for s, var in zip(hand['stations'], [0, .5, 1, 2]):
        s['afterSE'] = var**0.5
    compare(hand, ref)
    faults = [('stations', 1, 'mm', -4), ('stations', 3, 'se', 0),
              ('stations', 3, 'afterSE', 20),
              ('rows', 0, 'residual', -2), ('rows', 0, 'deleted', 2),
              ('rows', 2, 'deleted', 0), ('rows', 3, 'residual', float('nan')),
              ('choice', None, 'gain', 2), ('choice', None, 'from', 'C')]
    for group, i, key, corrupt in faults:
        bad = deepcopy(ref)
        record = bad[group] if i is None else bad[group][i]
        record[key] = corrupt
        try:
            compare(ref, bad)
        except ValueError:
            continue
        raise AssertionError(f'accepted corrupted {group}.{key}')
    return len(faults)


def main():
    rejected = controls()
    cases = list(inputs())
    batch = [dict(edges=e, budget=b) for _, e, budgets in cases for b in budgets]
    result = subprocess.run(['node', 'bridge.mjs'], cwd=ROOT, text=True,
                            input=json.dumps(batch), stdout=subprocess.PIPE,
                            timeout=60, check=True)
    answers = json.loads(result.stdout)
    if not isinstance(answers, list) or len(answers) != len(batch):
        raise ValueError('unexpected response count')
    report = dict(seed=SEED, numpy=np.__version__, limits_mm=ATOL,
                  negative_controls_rejected=rejected, networks=len(cases),
                  seeded_networks=len(cases)-2, refits=0, blind=0, pairs=0, checked=0,
                  augmented_fits=0, afterSE_values=0,
                  worst_mm=dict.fromkeys(ATOL, 0.0), real={})
    for name, edges, budgets in cases:
        oracle = reference(edges)
        base = oracle(budgets[0])
        n = len(base['stations'])
        report['pairs'] += n * (n-1) // 2
        report['refits'] += len(edges)
        report['blind'] += sum(r['deleted'] is None for r in base['rows'])
        for b in budgets:
            expected = oracle(b)
            if expected['choice']:
                report['augmented_fits'] += 1
                report['afterSE_values'] += n
            index = report['checked']
            try:
                errors = compare(expected, answers[index])
            except Exception:
                print(json.dumps(dict(name=name, seed=SEED, job=batch[index])), file=sys.stderr)
                raise
            for key, value in errors.items():
                report['worst_mm'][key] = max(value, report['worst_mm'][key])
            if name in ('river', 'keys'):
                report['real'].setdefault(name, {})[str(b)] = expected['choice']
            report['checked'] += 1
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == '__main__':
    main()
