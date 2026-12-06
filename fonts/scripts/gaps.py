import sys, collections, statistics
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *
import solve
def sign_gaps(sh, words):
    out=collections.defaultdict(list)
    for w,loc in words.items():
        g,_=sh.shape(w); pl=[sh.placed(x) for x in g]
        for i,x in enumerate(g):
            if not solve.is_stop(x[0]) or pl[i] is None: continue
            x0,y0,x1,y1=bbox(pl[i]); top=None
            for j in range(len(g)):
                if j==i or pl[j] is None: continue
                A,ax,ay=pl[j]
                lo,hi=max(ax,x0),min(ax+A.shape[1],x1+1)
                if lo>=hi: continue
                ys=np.nonzero(A[:,lo-ax:hi-ax].any(axis=1))[0]; ys=ys[(ys+ay)<y0+2]
                if len(ys):
                    t=ys.max()+ay; top=t if top is None else max(top,t)
            if top is not None: out[x[0]].append(((y0-top)*SCALE,w,loc))
    return out
if __name__=="__main__":
    sh=Shaper(sys.argv[1]); words=solve.words
    gp=sign_gaps(sh,words)
    for k,l in sorted(gp.items()):
        v=[a for a,_,_ in l]
        print(k,len(l),'med',round(statistics.median(v)),'p10',round(sorted(v)[len(v)//10]),'p90',round(sorted(v)[9*len(v)//10]),'max',round(max(v)))
    big=sorted([(a,w,loc,k) for k,l in gp.items() for a,w,loc in l],reverse=True)[:12]
    print(big)
