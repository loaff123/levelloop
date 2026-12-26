"""Build a small, repeatable archive or an isolated Pages folder."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys

ROOT = Path(__file__).resolve().parent
WEB = """
.nojekyll app.mjs index.html style.css network.mjs adjust.mjs groups.mjs export.mjs
examples/river.csv examples/keys.csv
""".split()
FILES = WEB + """
README.md ACCEPTANCE.md REPORT.md runtime.lock requirements.txt release.py browser.py
cli.mjs verify.mjs oracle.py bridge.mjs benchmark.mjs prepare.py examples/broken.csv
evidence/demo.json evidence/comparison.json evidence/oracle.json evidence/time.json
""".split()


def get(name):
    file = ROOT/name
    if file.resolve() != file or not file.is_file():
        raise ValueError(name)
    return file.read_bytes()


def stage(folder):
    folder.mkdir(parents=True)
    for name in WEB:
        p = folder/name
        p.parent.mkdir(exist_ok=True)
        p.write_bytes(get(name))


def build(dest):
    data = {name: get(name) for name in sorted(FILES)}
    data['MANIFEST.sha256'] = ''.join(
        f'{sha256(buf).hexdigest()}  {name}\n' for name, buf in data.items()).encode()
    with ZipFile(dest, 'x') as z:
        for name, buf in data.items():
            info = ZipInfo(f'LevelLoop/{name}', (2026, 12, 27, 1, 30, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, buf, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(sha256(dest.read_bytes()).hexdigest(), dest.name)


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--site':
        stage(Path(sys.argv[2]))
    elif len(sys.argv) == 2:
        build(Path(sys.argv[1]))
    else:
        raise SystemExit('release.py NEW.zip or release.py --site NEW_DIRECTORY')
