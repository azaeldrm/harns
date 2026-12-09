"""hint_fix.py <clips.jsonl> <result.jsonl>...: writes <result>.fixed.jsonl, where a run of 1-5 words whose letters and digits
equal a hint's is written as the hint ("Home Lab" -> "homelab"). Exact match only, nothing phonetic. Prints each change."""
import collections, json, re, sys
key = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
def fix(text, hints):
    want = {key(h): h for h in hints if len(key(h)) >= 4}
    words, out, i = text.split(), [], 0
    while i < len(words):
        for n in range(min(5, len(words) - i), 0, -1):
            run = " ".join(words[i:i + n]); tail = re.search(r"[.,?!;:]*$", run).group(); hint = want.get(key(run))
            if hint: out.append(hint + tail); i += n; break
        else: out.append(words[i]); i += 1
    return " ".join(out)
if __name__ == "__main__":
    clips = {r["id"]: r for r in map(json.loads, open(sys.argv[1]))}
    for f in sys.argv[2:]:
        seen = collections.Counter()
        with open(f.replace(".jsonl", ".fixed.jsonl"), "w") as o:
            for r in map(json.loads, open(f)):
                if r["event"] == "run":
                    new = fix(r["text"], [h for h in clips[r["id"]]["hints"].split(", ") if h])
                    if new != r["text"]: seen[f"{r['text'][:90]}  ->  {new[:90]}"] += 1
                    r["text"] = new
                o.write(json.dumps(r) + "\n")
        print(f.split("/")[-1], sum(seen.values()), "changed"); [print("   ", s) for s in seen]
