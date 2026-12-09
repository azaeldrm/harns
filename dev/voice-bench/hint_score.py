"""hint_score.py <clips.jsonl> <list.tsv the runs used> <plain.jsonl> <run.jsonl>...: for hint experiments. Terms right, split by
whether the app's hints named them; WER; false: hints written that were not said (in neither reference, spaces and case ignored);
changed: clips whose text differs from the plain run's; +fix: the same after hint_fix.py."""
import json, pathlib, sys
sys.argv, args = sys.argv[:1], sys.argv[1:]
import re, jiwer
from whisper_normalizer.english import EnglishTextNormalizer
from hint_fix import fix, key
norm = EnglishTextNormalizer()
clips = {r["id"]: r for r in map(json.loads, open(args[0]))}
hints = {l.split("\t")[0]: [h for h in l.rstrip("\n").split("\t")[2].split(", ") if h] for l in open(args[1])}
load = lambda f: {r["id"]: r for r in map(json.loads, open(f, errors="replace")) if r["event"] == "run" and r["iter"] == 0}
def errors(ref, hyp):
    r, h = norm(ref), norm(hyp)
    if not h: return len(r.split()), len(r.split())
    o = jiwer.process_words(r, h); return o.substitutions + o.deletions + o.insertions, len(r.split())
has = lambda t, x: re.search(r"(?<![a-z0-9])" + re.escape(t.lower()) + r"(?![a-z0-9])", x.lower()) is not None
plain = load(args[2])
print(f"{'run':34} {'hinted':>8} {'other':>8}   WER%  false changed bad")
for f in args[2:]:
    runs = load(f)
    for mode in ("", "+fix"):
        e = n = hr = ht = o = ot = false = changed = bad = 0
        for i, r in runs.items():
            c = clips[i]; text = fix(r["text"], hints[i]) if mode else r["text"]
            a = min((errors(c[k], text) for k in ("said", "written")), key=lambda x: x[0] / x[1]); e += a[0]; n += a[1]
            for t in c["terms"]:
                if any(key(t) in key(h) or key(h) in key(t) for h in hints[i] if len(key(h)) > 2): ht += 1; hr += has(t, text)
                else: ot += 1; o += has(t, text)
            said = key(c["said"]) + " " + key(c["written"])
            false += sum(has(h, text) and key(h) not in said for h in hints[i])
            changed += text != plain[i]["text"]; bad += r["status"] != "ok"
        print(f"{pathlib.Path(f).stem[:29] + mode:34} {hr:3}/{ht:<4} {o:3}/{ot:<4} {100*e/n:6.2f} {false:5} {changed:5} {bad:4}")
