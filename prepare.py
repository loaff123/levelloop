"""Convert two specific public NOAA NGS line files, retaining no personnel data."""
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen
import sys

DATA = {
    'L18355': ('river',73,'f7e18d9592084a1282149f97c57a95b7f95a92b5aff3aa2eec15acb3352c0f4f'),
    'L24718_51': ('keys',41,'194d6f28cede5448dc42a4b36f842415f02f63fa9434d005ce7aaa2ea45cfa05')
}
URL = 'https://ngs.noaa.gov/datasheets/leveling-projects/data/lines/{}_line.geojson'

def convert(raw,n,digest):
    if sha256(raw).hexdigest()!=digest:
        raise ValueError('Source changed, review observations before reuse')
    rows=['id,from,to,mm,m']
    for i,f in enumerate(json.loads(raw)['features'],1):
        p=f['properties']
        if (p['run_len_units'],p['elev_dif_units'],p['rejection_flag'])!=('KM','MT',''):
            raise ValueError('Unexpected unit or flag')
        mm=Decimal(p['elev_dif'])*1000
        m=Decimal(p['run_length'])*1000
        if m<=0 or m!=int(m) or not mm.is_finite():
            raise ValueError('Unexpected value')
        rows.append(f"R{i:03},{p['fromssn']},{p['tossn']},{mm:.2f},{int(m)}")
        if Decimal(rows[-1].split(',')[3])!=mm:
            raise ValueError('Lost precision')
    if len(rows)!=n+1:
        raise ValueError('Row count')
    return ('\n'.join(rows)+'\n').encode('ascii')

if __name__=='__main__':
    for h,(name,n,digest) in DATA.items():
        out=convert(urlopen(URL.format(h),timeout=30).read(),n,digest)
        with (Path(sys.argv[1])/(name+'.csv')).open('xb') as f:
            f.write(out)
        print(name,n,sha256(out).hexdigest())
