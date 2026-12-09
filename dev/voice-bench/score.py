"""score.py <clips.jsonl> <result.jsonl>...: WER (Whisper's English normalizer; corpus level) and technical-term recall.
A dictation clip has two right answers, as spoken ("dot T S X") and as written (".tsx"): the closer one counts.
A term counts only as it is written, ignoring case: what an agent could use without guessing."""
import json, pathlib, re, sys
import jiwer
from whisper_normalizer.english import EnglishTextNormalizer
norm = EnglishTextNormalizer()
clips = {r["id"]: r for r in map(json.loads, open(sys.argv[1]))}
def errors(ref, hyp):
    r, h = norm(ref), norm(hyp)
    if not h: return len(r.split()), len(r.split())
    o = jiwer.process_words(r, h); return o.substitutions + o.deletions + o.insertions, len(r.split())
def has(term, text): return re.search(r"(?<![a-z0-9])" + re.escape(term.lower()) + r"(?![a-z0-9])", text.lower()) is not None
print(f"{'run':48} clips   WER%  exact%  terms       fail")
for f in sys.argv[2:]:
    e = n = exact = t = tt = bad = seen = 0
    for r in map(json.loads, open(f, errors="replace")):
        if r["event"] != "run" or r["iter"] != 0: continue
        c = clips[r["id"]]; seen += 1; bad += r["status"] != "ok"
        a = min((errors(c[k], r["text"]) for k in ("said", "written")), key=lambda x: x[0] / x[1])
        e += a[0]; n += a[1]; exact += a[0] == 0
        tt += len(c["terms"]); t += sum(has(x, r["text"]) for x in c["terms"])
    if seen: print(f"{pathlib.Path(f).stem:48} {seen:5} {100*e/n:6.2f} {100*exact/seen:6.1f}  {t:3}/{tt:<3} {100*t/tt if tt else 0:5.1f}% {bad:3}")
