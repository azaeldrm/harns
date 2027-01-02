if A.daemon:
    daemon_run(A.daemon)
    sys.exit(0)
if A.skills or A.commands:
    if "emit_skills" not in globals(): done("Skills reader isn't loaded.")
    globals()["emit_skills"]()
    sys.exit(0)
label = A.label or A.app
if A.app not in READERS: done("Chat view doesn't read %s sessions yet." % label)
find, parse = READERS[A.app]
_fast = A.known and A.offset > 0 and A.brief and not A.recorded and os.path.isfile(A.known.split("#", 1)[0])
path = A.known if _fast else find()
if state["need"]: emit("NEED|" + state["need"])
if not path and state["need"]: done("Finding this %s conversation…" % label)
if not path:
    runs_from_start()
    done(state["waiting"] or "Waiting for this %s conversation to start." % label)
parse(path)
if state["fresh"] and not entries and not (A.brief and state["meta"].get("model")): runs_from_start()
emit("PATH|" + esc(path))
emit("HINT|" + esc(state["hint"]))
emit("OFFSET|%d" % state["next"])
if state["meta"]: emit("META|" + esc(json.dumps(state["meta"], separators=(",", ":"))))
if state["chain"] is not None: emit("LEAF|" + esc(state["chain"]))
if state["fresh"]: emit("RESET")
if state["clipped"]: emit("NOTE|" + esc("Showing the recent part of this session."))
if state["fresh"] and not entries: emit("NOTE|" + esc("No messages in this session yet."))
if A.brief:
    flush()
    sys.exit(0)
def recent(es):
    """The newest MAX_ENTRIES entries, ticks (times) not counted."""
    n = 0
    for i in range(len(es) - 1, -1, -1):
        if es[i]["kind"] != "tick":
            n += 1
            if n == MAX_ENTRIES: return es[i:]
    return es
for e in (recent(entries) if state["fresh"] else entries):
    k = e["kind"]
    if k == "tick": emit("S|" + esc(json.dumps({x: v for x, v in e.items() if x != "kind"}, separators=(",", ":")))); continue
    if k == "call": emit("C|" + esc(e["id"]) + "|" + esc(json.dumps(e["call"], separators=(",", ":"), ensure_ascii=False)))
    elif k == "out": emit("O|" + esc(e["id"]) + "|" + esc(e["text"]))
    elif k == "reasoning": emit("R|" + esc(e["text"]))
    elif k == "compact": emit("E|compact|" + esc(json.dumps({x: v for x, v in e.items() if x != "kind"}, separators=(",", ":"))))
    else: emit("M|" + e["role"] + "|" + e["phase"] + "|" + esc(e["text"]) + ("|" + esc(json.dumps(e["images"])) if e.get("images") else ""))
flush()
