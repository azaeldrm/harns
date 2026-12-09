"""Builds the clip sets in <out>: dictation (Kokoro TTS, 2 voices per prompt, a room-noise floor, phone-mic band), and seeded
samples of real speech (LibriSpeech test-clean, FLEURS en_us test). Writes clips.jsonl and, per set, <set>.tsv for voice-bench."""
import json, random, subprocess, sys, tarfile, pathlib, csv, io
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly
DEV = len(sys.argv) > 5 and sys.argv[5] == "dev"  # the tuning set: other prompts, voices and LibriSpeech clips
if DEV: from prompts_dev import CONVERSATIONS
else: from prompts import CONVERSATIONS
out, dl, voice_ts, bun = map(pathlib.Path, sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
rows = []

# The app's own hint builder, cut out of app/src/services/voice.ts (the rest of that file imports React Native).
src = voice_ts.read_text()
part = src[src.index("export const HINT_BUDGET"):src.index("/** What the conversation's recent rows say")]
(out / "hints.ts").write_text(part + "\nconst o = JSON.parse(await Bun.stdin.text());\nconsole.log(JSON.stringify(o.map(buildHints)));\n")
ask = [dict(machines=c["machines"], names=c["names"], folder=c["folder"], recent=c["recent"]) for c in CONVERSATIONS]
hints = json.loads(subprocess.run([str(bun), str(out / "hints.ts")], input=json.dumps(ask), text=True, capture_output=True, check=True).stdout)

from kokoro_onnx import Kokoro
k = Kokoro(str(dl / "kokoro-v1.0.onnx"), str(dl / "voices-v1.0.bin"))
VOICES = ["af_heart", "am_michael", "bf_emma", "bm_george", "af_nicole", "am_fenrir", "af_bella", "am_puck"]
if DEV: VOICES = ["af_sarah", "am_adam", "bf_isabella", "bm_lewis", "af_sky", "am_eric", "af_nova", "am_liam"]
rng = np.random.default_rng(8 if DEV else 7)
band = butter(4, [100, 7200], btype="band", fs=16000, output="sos")
n = 0
for c, h in zip(CONVERSATIONS, hints):
    for i, (said, written, terms) in enumerate(c["prompts"]):
        for v in (VOICES[n % 8], VOICES[(n + 3) % 8]):
            pcm, sr = k.create(said, voice=v, speed=float(rng.uniform(0.95, 1.2)), lang="en-gb" if v[0] == "b" else "en-us")
            x = resample_poly(pcm, 2, 3) if sr == 24000 else sys.exit(f"rate {sr}")
            x = np.concatenate([np.zeros(4800), x, np.zeros(8000)])  # the app keeps 300 ms before and 500 ms after speech
            x = sosfilt(band, x); rms = np.sqrt(np.mean(x[np.abs(x) > 1e-3] ** 2))
            x = x + rng.normal(0, rms * 10 ** (-25 / 20), len(x))  # 25 dB SNR
            x = 0.5 * x / np.max(np.abs(x))
            cid = f"dict-{c['name']}-{i:02d}-{v}"
            sf.write(out / f"{cid}.wav", x, 16000, subtype="PCM_16")
            rows.append(dict(id=cid, set="dictation", said=said, written=written, terms=terms, hints=h, voice=v, secs=len(x) / 16000))
        n += 1

pick = random.Random(7)
refs, audio = {}, {}
with tarfile.open(dl / "test-clean.tar.gz") as t:
    for m in t:
        if m.name.endswith(".trans.txt"):
            for l in t.extractfile(m).read().decode().splitlines(): a, b = l.split(" ", 1); refs[a] = b
        elif m.name.endswith(".flac"): audio[pathlib.PurePath(m.name).stem] = t.extractfile(m).read()
def add(name, items, count, skip=0):
    items = sorted(items); pick.shuffle(items); got = -skip  # same order each time, so dev starts after the reported clips
    for key, ref, blob in items:
        x, sr = sf.read(io.BytesIO(blob)); assert sr == 16000
        if not 3 <= len(x) / sr <= 30: continue
        got += 1
        if got <= 0: continue
        cid = f"{name}-{key}"; sf.write(out / f"{cid}.wav", x, sr, subtype="PCM_16")
        rows.append(dict(id=cid, set=name, said=ref, written=ref, terms=[], hints="", secs=len(x) / sr))
        if got == count: return
add("libri", [(a, refs[a], b) for a, b in audio.items()], 200, 200 if DEV else 0)
if not DEV:
  meta = {r[1]: r[2] for r in csv.reader(open(dl / "fleurs-test.tsv"), delimiter="\t", quoting=csv.QUOTE_NONE)}
  with tarfile.open(dl / "fleurs-test.tar.gz") as t:
    fl = [(pathlib.PurePath(m.name).stem, meta[pathlib.PurePath(m.name).name], t.extractfile(m).read()) for m in t if m.name.endswith(".wav") and pathlib.PurePath(m.name).name in meta]
  add("fleurs", fl, 200)
(out / "clips.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
# LibriSpeech with the conversations' hints, none of which is said: what boosting does where it shouldn't act
lib = [r for r in rows if r["set"] == "libri"]
(out / "libri-hinted.tsv").write_text("".join(f"{r['id']}\t{r['id']}.wav\t{hints[i % len(hints)]}\n" for i, r in enumerate(lib)))
for s in ("dictation", "libri") + (() if DEV else ("fleurs",)):
    (out / f"{s}.tsv").write_text("".join(f"{r['id']}\t{r['id']}.wav\t{r['hints']}\n" for r in rows if r["set"] == s))
    d = [r["secs"] for r in rows if r["set"] == s]; print(s, len(d), f"{min(d):.1f}-{max(d):.1f} s, total {sum(d):.0f} s")
for h in hints: print("HINTS:", h)
