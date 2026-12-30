# harns bridge for Hoxus: contract (version 1.2)

**Changed in 1.2:**
- A session's `subAgents` and `activeSubAgents` are agents only. The plain terminals under it are apart: `shells` (how many) and
  `childShells`. `close_session` answers `closedSubAgents` (agents) and `closedShells`.
- A plain terminal is only what hc says of it: `app` is its program (`bash`, `sh`, `python3`; no longer `shell`), `title` its hc name or else
  that program, `name` only when hc has one. **Tell a shell by `status: "shell"`, not by `app`.**
- `list` with `include_shells: true` returns every shell, also those an agent opened.
- `list` takes `parent`: what runs under one session.
- `ping` gives `version: 1.2`.

**Changed in 1.1** (1 never shipped). Plain terminals (bash, python3…) no longer mix with agents:
- Their `status` is `shell`. The status and the filter `running` are gone; `status_filter: "running"` is `invalid_args`.
- `list`, and `query` in every method, leave them out unless `include_shells: true` (or, in `list`, `status_filter: "shell"`).
  `terminal` still reaches them.
- `counts` has `shells` in place of `running`; every other count is of agents only.

On the phone, `com.hoxus.android` asks `dev.azaeldrm.harns` about, and acts on, the agents of every paired machine.

## Calling

```kotlin
val bundle = contentResolver.call(Uri.parse("content://dev.azaeldrm.harns.bridge"), method, argsJson, null)
val json = bundle?.getString("json")
```

- `method`: `ping`, `list`, `status`, `focus`, `read`, `send`, `interrupt`, `new_session`, `close_session`.
- `arg`: a JSON object as a string. Null or empty means `{}`. `extras` is ignored.
- **Never on the main thread:** a call blocks until harns answers (up to 15 s or 35 s, below).
- **Manifest of Hoxus** (package visibility):
  `<queries><package android:name="dev.azaeldrm.harns" /><provider android:authorities="dev.azaeldrm.harns.bridge" /></queries>`
- harns not installed, or a version without the bridge: `call` throws `IllegalArgumentException` (unknown authority).
  A process that dies mid-call gives a null Bundle or a `DeadObjectException`. Treat all of these as "unavailable".
- At most 8 calls wait at once; another gets `code:"error"`, "harns is busy with other calls".

Arguments: unknown fields are ignored. Null and blank strings count as left out. A field of the wrong type, or an
argument that isn't a JSON object, is `invalid_args`.

## Envelope

```json
{"ok": true, "label": "Sent to Fix login on hilltop", "result": { }}
{"ok": false, "code": "not_found", "error": "No session matches \"login\"", "notConnected": [ ]}
```

`label` is a short line for a person. `error` is a sentence for a person. Ignore fields you don't know.

| code | when |
|---|---|
| `unauthorized` | the toggle is off, Hoxus is signed with another key than the one allowed, or the caller isn't `com.hoxus.android` |
| `invalid_args` | bad JSON or type, unknown method or filter, unknown `agent`, program not installed, unknown folder name, no session said and none open, an ambiguous machine, address or (for send, interrupt, close_session) query |
| `not_found` | no session or machine matches |
| `offline` | the machine isn't connected; or nothing matched and none of the machines searched is connected |
| `timeout` | no answer in time |
| `error` | anything else, with the reason in `error` |

Extra fields an error may have:

| field | meaning |
|---|---|
| `maybeDone: true` | the action was started and may still go through. **Don't retry by yourself**: look with `read` or `list` first. Without it, a `timeout` or `offline` did nothing. |
| `candidates: [{id,title,status,app,machine}]` | up to 5 sessions that fit equally well: ask which, then pass its `id` as `terminal` |
| `machines: [{id,name,state?}]` | the machines to choose from |
| `notConnected: [{id,name,state,detail?}]` | machines that couldn't be searched, so it may be there |
| `folders: [string]`, `agents: [string]` | what `new_session` would accept |
| `reason: "blocked"` | (`send`) the agent waits on a question and takes no message until it is answered in harns |

## Objects

**Session**
```
{ id: "<machineId>/<address>", machineId, machine: "<name>", address: "t7", title, app, status, active, deepLink,
  name?, cwd?, template?, parent?: "<machineId>/<address>", subAgents?: number,
  activeSubAgents?: [{ id, title, status, app }],
  shells?: number, childShells?: [{ id, address, name?, app, cwd? }], stale?: true }
```
- `title`, of an agent: what harns's tree shows. The person's own name for it (`harns.title`), then the terminal's title (without the
  program's or folder's name around it), the conversation's logged title, the hc name, the program's name. (A sub-agent's hc name
  comes before its logged title.) Of a plain terminal: its hc name, else its program.
- `name`: the terminal's name in hc, left out when it has none.
- `app`: `claude-code`, `codex`, `pi`, `opencode`, `hermes`, `antigravity` or the name another agent reports. Of a plain terminal: the
  program hc says runs in it.
- `cwd`: the folder the program is in now, else the one it was started in, both from hc.
- `status`: `blocked` (waits on the person), `error`, `working`, `done` (finished, not looked at yet), `idle`, `shell` (a plain
  terminal, not an agent). A sub-agent that finished is `idle`, as in the tree.
- `active`: the session open on screen in harns, or the last one while harns is behind another app. Not "busy".
- `parent`: for an agent, only while the parent runs. For a plain terminal, whatever hc has, even if that one ended.
- `subAgents`: how many agents run under it, at any depth; `activeSubAgents` are those working or blocked.
- `shells`: how many plain terminals run under it, at any depth; `childShells` are the first 10. Both left out when there are none, as
  are `subAgents` and `activeSubAgents`. ("2 sub-agents and a shell, gallery-serve")
- `stale`: its machine isn't connected; this is how harns last saw it.

**Machine** `{ id, name, state, detail? }`, `state`: `connected`, `connecting`, `offline`, `incompatible`.

## Methods

All machines count the same, and sub-agents, orchestrators and workers are sessions like any other.

**Naming a session** (`focus`, `read`, `send`, `interrupt`, `close_session`):
1. `terminal`: `<machineId>/<address>`, `<machine name>/<address>`, or a bare `<address>` (if two machines have it: `invalid_args` + `candidates`).
2. else `query`, among agents only unless `include_shells` is true: every telling word must appear in its title, name, folder, path, app, template, machine or address. Titles and
   names weigh most; ties go to blocked, then working, then the latest change.
   When only plain terminals match, the `not_found` says so.
3. else the session with `active: true`, if any (not for `close_session`).

`machine` limits the search to one machine: its id or name, or a part only one name has (`hilltop`).

`focus` and `read` open the best match and give up to 4 `alternatives`. `send`, `interrupt` and `close_session` refuse to
choose between equally good matches.

| method | arguments | result | limit |
|---|---|---|---|
| `ping` | none | `{ version: 1.2, appVersion, machines }`. Doesn't wait for machines. | 15 s |
| `status` | none | `{ machines, activeSession: Session or null, counts, workingOrBlocked: [Session] }` | 15 s |
| `list` | `query?, machine?, parent?, status_filter?, include_sub_agents?, include_shells?, limit?` | `{ sessions: [Session], total, machines, parent?: Session, alternatives? }` | 15 s |
| `focus` | `terminal?, query?, machine?, include_shells?` | `{ session, deepLink, navigated, alternatives? }` | 15 s |
| `read` | `terminal?, query?, machine?, include_shells?, max_chars?` | see below | 15 s |
| `send` | `terminal?, query?, machine?, include_shells?, message` | `{ session, queued }` | 35 s |
| `interrupt` | `terminal?, query?, machine?, include_shells?` | `{ session }` | 35 s |
| `new_session` | `agent?, machine?, folder?, name?, task?, focus?` | `{ session, deepLink, navigated }` | 35 s |
| `close_session` | `terminal?, query?, machine?, include_shells?` (one of the first two is required) | `{ session, closedSubAgents, closedShells }` | 35 s |

- **`counts`**: `{ total, primary, subAgents, working, blocked, done, idle, error, shells }`. All but `shells` count agents only.
  `total` is `primary` + `subAgents`. An agent started from a plain terminal is primary, though it has a `parent`.
- **`list`**: `limit` 30 by default, 1 to 200; `total` is how many matched.
  - `status_filter`: `all` (default), `attention` (blocked or done), `working`, `blocked`, `done`, `idle`, `error`, `shell`. Anything else is
    `invalid_args`, with the valid values in `error` (for `running` it suggests `working` or `all`).
  - Plain terminals come only with `include_shells: true` (under `all`) or `status_filter: "shell"`, with or without a `query`. Then every
    one comes, also those an agent opened, whatever `include_sub_agents` says. They rank last: mind `limit`.
  - With `query`: best match first, sub-agents always included.
  - Without: most urgent first (blocked, error, working, done, idle, shell), main sessions only, unless `include_sub_agents` is true or
    the filter is `working`, `blocked` or `attention` (then `include_sub_agents: false` leaves them out).
  - `parent`: only what runs under that session, at any depth and without itself: its agents always, its plain terminals with
    `include_shells: true`. `t7` and `<machine>/t7` are addresses; anything else is a query, resolved as `focus` does (agents first; a plain
    terminal only with `include_shells` when no agent matches). The answer's `parent` is the session taken, with `alternatives` if
    others matched. `not_found`, `offline` and `invalid_args` + `candidates` as for `focus`. The other arguments narrow the sub-tree.
- **`navigated`**: harns was in front and opened the session itself. When false, launch `deepLink` (if you want it open).
- **`read`**: `{ session, source, text, turns, truncated, fresh, waitingOn?, alternatives? }`. `max_chars` 2400 by default, 200 to 40000.
  - `source: "transcript"`: the conversation's newest turns that fit. `turns: [{ role: "user"|"assistant"|"agent", text }]`
    (`agent`: another agent's message), tool calls left out; `text` is the same as one string, each turn after its speaker's name.
  - `source: "terminal"`: the end of the terminal's text, for plain terminals and conversations not found. `turns` is `[]`.
  - `fresh: false`: from the copy harns keeps of conversations that were opened in it, since the machine couldn't be reached. Without
    such a copy: `offline`. A bridge `read` keeps none. `truncated`: there was more.
  - `waitingOn: { question, options: [string] }` when the agent is blocked and its question could be read. Answering it isn't part of this version.
- **`send`**: `queued: false` means it was typed to the agent (or given to Codex's daemon). If the machine is offline and harns
  still knows the session from before, the message is **queued** (`queued: true`): it goes when the machine is linked again and the
  agent is idle, within 24 hours, and shows above the session's message box, where it can be removed. A session harns hasn't seen since
  it started can't be queued for: `offline` or `not_found`, with `notConnected`. A message starting with `/` runs as a command.
- **`new_session`**: `agent` is `claude`/`claude-code`, `codex`, `antigravity`/`agy`, `pi`, `opencode`, `hermes`, or `shell`/left out for a
  plain terminal. Anything else is `invalid_args` pointing to `focus` and `list`. `machine` left out: the only connected one, else the
  one of the active session, else `invalid_args` + `machines`. `folder`: a path (`/…`, `~/…`) or the name of a folder harns has seen on that
  machine; left out, the home folder (Hermes always uses its own). `name` becomes its title. For a plain terminal it becomes its hc name, in hc's
  spelling ("Dev server" is `dev-server`, or `dev-server-2` if taken), so read it back from `session`. `task` is its first message and needs
  an agent. `focus` (default true): opens it when harns is in front; Hoxus decides about `deepLink` otherwise.
- **`close_session`**: ends the session and everything it started, at once and for good (its log stays under Past). harns asks nothing:
  Hoxus confirms first. Resolve it with `focus` or `list`, name it, its `subAgents` and its `shells` in the confirmation, then pass its `id`.

## Timeouts and cold start

- The limits run from the call's arrival and include starting harns. harns answers `timeout` by itself just before them, so use
  slightly longer ones of your own (17 s and 37 s).
- harns open, or watching in the background: answered over the links already up.
- harns not running: the call starts it without a screen. It then links to its machines and waits until each has connected or failed
  three times, at most 8 s, and at most 4 s more once the first is up. Measured on an emulator with two machines: `list` in
  3.4 to 3.8 s, 5.4 s with one of them offline, and `read` in 5.4 s when the links had been closed. A machine still `connecting` in `machines` hasn't been searched: ask again shortly.
- After the last call harns keeps its links for 20 s, then closes them. Follow-up questions within that time are quick.
- A machine that was offline is tried again at growing intervals (up to 30 s or so), so one that just came back can still be `offline` for
  that long. Opening harns tries at once.
- After a cold start harns knows only the machines it can reach: a session on an offline one is `not_found` with `notConnected` (or
  `offline` when none is connected), and can't be queued for.
- `active` and `activeSession` are empty after a cold start: nothing has been open yet.
- Nothing is started when less than 1.5 s is left; that `timeout` has no `maybeDone`.

## Settings and pairing

harns › Settings › **Voice assistant** › **Allow Hoxus voice control**, off by default.

- Turning it on pins the SHA-256 of the certificate the installed Hoxus is signed with, shown as its first and last eight
  digits. Turning it off forgets it: every call is refused at once.
- No toggle shows while Hoxus isn't installed ("Hoxus isn't installed on this phone").
- Hoxus updated with the same key: nothing to do. Signed with another key (a debug build against a release): calls get
  `unauthorized`, and the section shows **Allow the installed Hoxus…**, which asks before it pins the new key.
- On `unauthorized`, tell the person to open that setting (`harns://settings/voice-assistant` opens the section; `harns://settings` opens Settings) and show `error` as it is.

## Deep links

`harns://agent/<machineId>/<address>`, each part percent-encoded (`encodeURIComponent`). Use `deepLink` as it is given rather than building it.

```kotlin
startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)).setPackage("dev.azaeldrm.harns").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
```

It opens that agent whether harns is closed, running without a screen after a call, or open on another screen. While its machine
connects, the screen says "Connecting to <machine>…"; if the agent has ended, "This agent is gone." Android lets an app start another's screen only while it is
itself visible (or has an exemption, such as being the default assistant).
