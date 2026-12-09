"""ci.py <clips.jsonl> <base.jsonl> <run.jsonl>...: WER with a 95% range, and the paired difference from base (resampled 5000 times;
a dictation prompt's two voices stay together)."""
import json, pathlib, sys
import numpy as np, jiwer
from whisper_normalizer.english import EnglishTextNormalizer
norm = EnglishTextNormalizer(); clips = {r["id"]: r for r in map(json.loads, open(sys.argv[1]))}
def err(ref, hyp):
    r, h = norm(ref), norm(hyp); n = len(r.split())
    if not h: return n, n
    o = jiwer.process_words(r, h); return o.substitutions + o.deletions + o.insertions, n
def load(f): return {r["id"]: min((err(clips[r["id"]][k], r["text"]) for k in ("said", "written")), key=lambda x: x[0] / x[1]) for r in map(json.loads, open(f, errors="replace")) if r["event"] == "run" and r["iter"] == 0}
def group(d):
    g = {}
    for i, (e, n) in d.items():
        k = i.rsplit("-", 1)[0] if i.startswith("dict-") else i; a = g.get(k, (0, 0)); g[k] = (a[0] + e, a[1] + n)
    return g
base = group(load(sys.argv[2])); ids = sorted(base); pick = np.random.default_rng(1).integers(0, len(ids), (5000, len(ids)))
wer = lambda a, i: 100 * a[i, 0].sum(-1) / a[i, 1].sum(-1)
B = np.array([base[i] for i in ids])
for f in sys.argv[2:]:
    d = group(load(f)); a = np.array([d[i] for i in ids]); s = wer(a, pick); diff = s - wer(B, pick); p = lambda x: "%.2f to %.2f" % tuple(np.percentile(x, [2.5, 97.5]))
    print(f"{pathlib.Path(f).stem:42} {100*a[:,0].sum()/a[:,1].sum():5.2f}%  ({p(s)})   vs base {p(diff)}")
