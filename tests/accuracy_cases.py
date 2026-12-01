# An independent port of lichess's game accuracy (lila's AccuracyPercent.scala
# and scalalib's Maths.scala) to Python, written from the Scala and not from
# our C++ or TypeScript, plus our one change (the loss relative to the chance
# the player had, docs/accuracy.md), which makes tests/accuracy-cases.json:
#
#   python3 tests/accuracy_cases.py > tests/accuracy-cases.json
#
# tests/accuracy_test.cpp and web/src/accuracy.test.ts check both copies of
# accuracy (include/catan/accuracy.hpp, web/src/accuracy.ts) against it.
import json, math
def acc(before, after):
    if after >= before: return 100.0
    d = before - after
    raw = 103.1668100711649 * math.exp(-0.04354415386753951 * d) + -3.166924740191411
    return min(100, max(0, raw + 1))
def sd(xs):
    m = sum(xs)/len(xs); return math.sqrt(sum((x-m)**2 for x in xs)/len(xs))
def sliding(xs, k):
    if len(xs) <= k: return [xs]
    return [xs[i:i+k] for i in range(len(xs)-k+1)]
BASELINE = 0.25  # the chance of a seat of four at the start
FLOOR = 0.02     # chances below this count as this
def relative(loss, chance):
    return BASELINE * loss / max(chance, FLOOR)
def game(reviews):
    # lichess: before = chance before move, after = chance after move; for us before-after = loss
    n = len(reviews)
    chance = [100*r['best_value'] for r in reviews] + [100*reviews[-1]['played_value']]
    w = max(2, min(8, n // 10))
    windows = [chance[:w]] * (min(w, len(chance)) - 2) + sliding(chance, w)
    weights = [max(0.5, min(12, sd(x))) for x in windows]
    losses = [relative(r['loss'], r['best_value']) for r in reviews]
    accs = [acc(100*l, 0) if l > 0 else 100.0 for l in losses]
    weighted = sum(a*x for a, x in zip(accs, weights)) / sum(weights[:n])
    harmonic = n / sum(1/max(1, a) for a in accs)
    return dict(accuracy=(weighted+harmonic)/2, weighted=weighted, harmonic=harmonic)
def series(n, f):
    out = []
    for i in range(n):
        best, loss = f(i)
        out.append(dict(best_value=round(best, 4), played_value=round(best - loss, 4), loss=round(loss, 4)))
    return out
if __name__ == '__main__':
    cases = []
    cases.append(dict(name='one best move', reviews=series(1, lambda i: (0.3, 0.0))))
    cases.append(dict(name='noise below zero counts as best', reviews=series(3, lambda i: (0.25 + 0.01*i, -0.012))))
    cases.append(dict(name='one blunder among good moves', reviews=series(25, lambda i: (0.25 + 0.005*i, 0.20 if i == 12 else 0.01))))
    cases.append(dict(name='a swinging game, window of 8', reviews=series(90, lambda i: (0.5 + 0.4*math.sin(i/7), 0.03*((i*7) % 5)))))
    cases.append(dict(name='a lost game: small losses of a small chance', reviews=series(15, lambda i: (0.03, 0.01))))
    cases.append(dict(name='below the floor', reviews=series(12, lambda i: (0.005, 0.004))))
    cases.append(dict(name='a won game: the same loss weighs less', reviews=series(30, lambda i: (0.8 + 0.005*(i % 3), 0.04))))
    for c in cases: c.update(game(c['reviews']))
    print(json.dumps(dict(source='lichess AccuracyPercent.gameAccuracy, ported to Python independently of the C++ and TypeScript code', cases=cases), indent=1))
