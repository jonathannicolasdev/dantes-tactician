# Rebuilds ui/coast.json from GSHHG full-resolution coastlines.
# Source: the gshhs_f files in the PyPI package basemap-data-hires (GSHHG, LGPL). Needs numpy and shapely.
import json,sys
import numpy as np
from shapely.geometry import Polygon,box,LineString
from shapely.ops import unary_union
D=sys.argv[1].rstrip('/')+'/'
areas={'busuanga':box(119.2,11.7,121.6,14.6),'boracay':box(121.7,11.75,122.2,12.2)}
polys={k:[] for k in areas}
f=open(D+'gshhs_f.dat','rb')
for l in open(D+'gshhsmeta_f.dat'):
    p=l.split(); lev=int(p[0]); s,n=float(p[3]),float(p[4])
    if lev!=1 or n<11.8 or s>14.4: continue
    f.seek(int(p[5])); a=np.frombuffer(f.read(int(p[6])),dtype='<f4').reshape(-1,2)
    if a[:,0].max()<119.3 or a[:,0].min()>122.3: continue
    g=Polygon(a).buffer(0)
    for k,b in areas.items():
        c=g.intersection(b)
        if not c.is_empty: polys[k].append(c)
out={}
for k,t in (('busuanga',.0012),('boracay',.0002)):
    u=unary_union(polys[k]); raw=u
    u=u.simplify(t); gs=[g for g in getattr(u,'geoms',[u]) if g.geom_type=='Polygon' and g.area>(4e-6 if k=='busuanga' else 1e-7)]
    out[k]=[[[round(x,4),round(y,4)] for x,y in g.exterior.coords[:-1]] for g in gs]
    print(k,len(gs),'islands',sum(len(r) for r in out[k]),'points')
json.dump(out,open('ui/coast.json','w'),separators=(',',':'))
