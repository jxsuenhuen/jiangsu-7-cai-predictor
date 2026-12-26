"""Historical controls A/B. Count a draw once even if multiple pairs match."""
from functools import lru_cache


def solve(tables, previous=()):
    """Maximize unique winning draws. With previous, allow <=2 hits per prior ticket."""
    last = len(tables)
    nprior = len(previous)
    if nprior > 3:
        raise ValueError("at most three prior tickets")

    # Two bits per previous ticket. A count of three prunes a path immediately,
    # so the packed counters cannot carry into a neighboring field.
    flags = [[sum(1 << (2*k) for k, v in enumerate(previous) if v[p] == str(b))
              for b in range(10)] for p in range(last + 1)]
    allowed = [all(((flag >> (2*k)) & 3) < 3 for k in range(nprior))
               for flag in range(1 << (2*nprior))]

    @lru_cache(None)
    def cap(pos, digit, flag):
        # Counting matching pairs separately bounds the additional union size.
        if pos == last:
            return 0
        high = -1
        for b in range(10):
            tag = flag + flags[pos + 1][b]
            if allowed[tag]:
                upper = tables[pos][10 * digit + b].bit_count() + cap(pos + 1, b, tag)
                high = max(high, upper)
        return high

    best = -1
    chosen = None

    def visit(pos, digit, prefix, matches, tag):
        nonlocal best, chosen
        n = matches.bit_count()
        if n + cap(pos, digit, tag) <= best:
            return
        if pos == last:
            best = n
            chosen = prefix
            return
        for b in range(10):
            bits = matches | tables[pos][10*digit + b]
            nxt = tag + flags[pos+1][b]
            if allowed[nxt] and bits.bit_count() + cap(pos+1, b, nxt) > best:
                visit(pos+1, b, prefix*10+b, bits, nxt)

    # Ascending traversal and strict improvement give lexical tie-breaking.
    for d in range(10):
        visit(0, d, d, 0, flags[0][d])
    cap.cache_clear()
    return str(chosen).zfill(last+1), best
