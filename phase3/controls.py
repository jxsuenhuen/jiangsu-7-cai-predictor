"""Historical controls A/B. Count a draw once even if multiple pairs match."""
from functools import lru_cache


def solve(tables,previous=()):
    # Upper bound for a remaining path with fixed previous digit: count all
    # remaining matching pairs separately. The objective instead uses set union.
    last=len(tables)
    bounds=[[0]*10 for i in range(last+1)]
    for pos in range(last-1,-1,-1):
        for d in range(10):
            bounds[pos][d]=max(tables[pos][10*d+b].bit_count()+bounds[pos+1][b] for b in range(10))
    # Three preceding simulated tickets, at most two matches per ticket.
    nprior=len(previous)
    if nprior > 3:
        raise ValueError("at most three prior tickets")
    flags=[[sum((1<<(2*k)) for k,v in enumerate(previous) if v[p]==str(b)) for b in range(10)] for p in range(last+1)]
    allowed=[all(((flag>>(2*k))&3)<3 for k in range(nprior)) for flag in range(1<<(2*nprior))]
    @lru_cache(None)
    def cap(pos,d,flag):
        if pos==last:return 0
        if not nprior:return bounds[pos][d]
        high=-1
        for b in range(10):
            tag=flag+flags[pos+1][b]
            if allowed[tag]:
                high=max(high,tables[pos][10*d+b].bit_count()+cap(pos+1,b,tag))
        return high
    best=-1
    chosen=None
    def visit(pos,prior,prefix,matches,tag):
        nonlocal best,chosen
        n=matches.bit_count()
        if n+cap(pos,prior,tag)<=best:return
        if pos==last:
            best=n
            chosen=prefix
            return
        for b in range(10):
            bits=matches|tables[pos][10*prior+b]
            nex=tag+flags[pos+1][b]
            if allowed[nex] and bits.bit_count()+cap(pos+1,b,nex)>best:
                visit(pos+1,b,prefix*10+b,bits,nex)
    # Lexical order breaks ties with no draw-dependent randomness.
    for d in range(10):visit(0,d,d,0,flags[0][d])
    cap.cache_clear()
    return str(chosen).zfill(last+1),best
