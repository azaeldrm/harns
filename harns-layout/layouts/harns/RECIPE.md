# harns

A herdr window for keeping up with the coding agents on all your machines. The sidebar lists each machine's
agents with their status, folder, branch and context used, and each agent opens as a chat or its live terminal. The
status bar and a Stats panel on the right show the Claude Code, Codex and Antigravity quota left and the tokens spent.

![harns](preview.png)

This file is the brief: enough to build harns from an empty folder. The files next to it are one build of it. What
harns offers and how to add it, for people: [README.md](README.md).

To add it, run `./install.sh` from a clone of the repository (or `python scripts/install.py`). By hand, copy
more than the layout and its mods, from this folder: `layouts/harns.json` with its picture `layouts/harns.svg` (the
sketch Herdr's layout picker shows), every folder in `mods/` (agent-chat's among them), `themes/harness.json` and
`brand-assets/`, merge `programs.json`'s entries into yours, and add `layouts/harns.keys.json` to your `keys.json` as
its `layout:harns` section.

## What you see

Left to right: a sidebar, then the work column. There's no system title bar.

- **Sidebar** (340 px, `surface` `#0e1012`; drag 44–480 px, or fold to a 52 px icon rail;
  76 px on macOS):
  - **Brand** (46 px, drags the window): the animated harns logo (28 px), "harns"
    (16 px semibold), then the home button, which shows Home. The logo folds the sidebar to the rail and back.
  - **Agents:** grouped by machine, with no heading. Each group has its system's icon (Windows, macOS, or the Linux
    distribution: os-release's ID, else its family, else Tux; Omarchy by its `~/.local/share/omarchy`; the BSDs by
    `uname`; Windows only when `cmd.exe /c ver` says so), asked each machine once a run and kept for the next, which shows
    it until the machine answers again (a drive or a screen before it ever has); the machine's name (this computer's own
    name, or a nickname; 13 px and gray like the icons, starting where its agents' titles do), a + to start an agent
    there, a row of CPU, RAM and GPU rings (one per GPU, in the accent), then its agents. Each agent is a two-line card: the program icon, the
    session's own title (without the harness's prefix, and the folder Pi and Codex add after it; else the
    program's name) and its status; under it, in 11.5 px dim, a 14 × 3 px bar of its context window under the icon, as on the
    rail, then its folder (the session's, from the log agent-chat found for it,
    shared `herdr-chat.paths`; else the pane's) and git branch. Live top-level coding agents started outside Herdr
    without a `herdr.space` label (e.g. `hc run --no-parent`) are labeled into a space on their machine once its layout
    is ready so they appear alongside the rest. Sub-agents hang under their parent as a
    tree (26 px rows; in Tree their bot has no antenna, `harns-chrome/bot-small.svg`). In Tree the program's logo sits
    on the bot's corner on a halo of itself in the row's color (copies nudged 1 px each way), not a disc; a picture
    icon keeps the disc. Its terminals that aren't agents (a shell, a dev server, lazygit) follow its agents, a 28 px row
    each: the program's icon in the agents' icon column, the program running now and its folder; a click focuses it and
    shows the Terminal view; on the rail, just the icon, on the agents' axis, with the rest in its tooltip. The machine's
    name is followed by its counts, each with its icon: agents (a bot), and terminals (`>_`) when it has any.
    A machine with no agents says "No agents", "Connecting…" or "Offline".
    The list scrolls without a scrollbar; where more is out of sight, its top (under the logo) and bottom (over the
    footer) fade, as 32 px of 12 bands of `surface`. The position is followed from the wheel (a mod can't read it).
    That's the Classic style (shared `harness.sidebar` `classic`); the Tree style (the default) drops the band's box,
    system icon, rings and counts and hangs each machine's agents and terminals from its icon (a laptop or a server) on
    1 px lines, each agent's bot icon with its program's icon small at its corner (or the theme's own
    glyphs where it has them, `theme-art.js`: Hollowfall's masks). The machine's icon sits in a 22 px
    disc the colour of the band's hover, open and on the rail; the line starts under the disc and runs out of the band,
    drawn before it, so a hovered band covers both and only the icon stays. The icon's centre is where the rail centres
    it, so it doesn't move as the sidebar folds. In both, machines can be dragged into an order by their bands (kept in
    the mod's localStorage, `machines.order`).
  - **Past sessions**, pinned below the scrollable agent list (always visible while scrolling): one row (a clock, "Past
    sessions", how many, a chevron), closed by default and closed again after a reload. Opening it takes over the
    sidebar from the top with its own pinned header (and a close button back to the agent list), a pinned search field,
    and a virtualized scrollable list of every machine's Claude Code, Codex, Pi, OpenCode,
    Hermes and Antigravity sessions not open as agents now, the last written first, under Today, Yesterday, This week and
    Earlier. Each is two lines: the harness's logo, the session's name and how long
    ago; then a chip with the machine (its icon and name) and the folder. The name is the one its terminal was given
    while it ran (hc's `--name`, or a rename from the phone), else the harness's own title (set by hand, else its own),
    else the first typed message without hc's wrapper and a leading slash command, "Read and follow <path>" shown as the
    brief's file or folder name. Search looks for every word in the name, title, first message, folder, machine and
    harness. Sub-agents (agents another one started with `hc run`) fold under the session that started them, or the one
    that started that: one entry, its name and `N sub-agents` (`, N running` while some still are), a chevron unfolding
    them, each reopenable on its own, and a click on the entry reopens that session. While that session still runs, its
    closed sub-agents wait under its name, tagged `running` and `N closed sub-agents`, and a click shows it. A search
    matching a sub-agent opens its group to the matches. The sidebar writes down which live terminal started which (hc's
    `parent`) and the names of those given one, in its localStorage `past.links`, kept 30 days (named ones a year), and
    finds each one's log: the one the chat read for it, else the session of its harness that started in its folder soonest
    after it, within 2 minutes. Sub-agents from before this was written down stand alone. A click reopens it on its machine, in its folder,
    with the harness's resume command (`claude --resume <id>`, `codex resume <id>`, `pi --session <log>`, `opencode
    --session <id>`) after the program as that machine's `knownAgents()` starts it, as Home starts an agent: a tab in a
    space already there, else a new space. Each machine lists its newest 2,000, kept in the mod's localStorage (`past`),
    so the list shows at once, a reload included. An agent that closes joins the list as soon as it's gone, when its
    session was already kept. Opening the row reads the lists again, and so does every 30 s and each agent closing while
    it's open: `past_sessions.py` runs on this computer and every machine that's connected (`python3 -c`, standard
    library only, the start and end of each log), returning only the sessions written since the newest one already kept
    and merging them into what was kept, with a full reconcile once a day to prune deleted logs. Search looks through all of
    them, not just the ones shown. A machine that can't be reached keeps its last list, dimmed, its chip saying
    `offline`; clicking one says so. Nothing on the rail.
  - **Token usage** (shared `harness.usage`, Settings → Sidebar → Token usage, after Show token usage, shared
    `harness.token-usage`, off by default; off hides the strip, the footer's columns and the rail's, and greys the cards,
    while the readings go on for the stats sidebar): every harness's tokens on every machine,
    by day, in the time zone the app runs in. Fresh tokens (input, output, cache writes) make the numbers and columns;
    tokens read from the cache are in the card only. `strip` (the default): a row under the list, "Usage" with the token
    icon (coins) and today's tokens in gray over 14 columns, today's in the accent at the right. `footer`: no row; seven
    4 px columns, the token icon and today's tokens in gray at the footer's right end. Resting on either hangs a 320 px
    card beside the sidebar, in line with the work area: the last 14 days, newest first, each a bar split by harness (Claude Code `#d97757`,
    Codex `#8b9cf7`, OpenCode `#6cc4a1`, Pi `#d4b85c`) with its fresh and cached tokens, then the totals, the daily
    average, and any machine that couldn't be read. On the rail, with either setting, the bottom of the list shows the
    token icon and today's tokens in gray on top, as the Strip's, over five columns as tall as the Strip's (24 px)
    across the rail, centred on the icon axis, with the same card.
  - **Activity chart** (shared `harness.activity`, Settings → Sidebar, off by default; not on the rail): under the list,
    above the usage, fresh tokens per day as GitHub draws contributions, an 8 px square per day (radius 2), a column
    per week from Sunday (top) to Saturday, this week's the last: as many weeks as fit 3 px apart inside the sidebar's
    16 px sides (27 at the default width, at most 53), spread to both sides; empty days `raised`, the rest in four
    steps from `surface` to the accent (25, 50, 75 and 100% over it) by the quartiles of the shown days that had use, so
    each theme colours it. A square's tooltip names its day and tokens ("Mon 8 Dec: 666K tokens"); under the squares,
    "N tokens in W weeks" in `dim` 10 px. Usage readings ask each machine for 371 days (53 weeks), and `machine-sidebar`
    keeps every day's total that long in its own storage, each the highest read, so the chart outlasts the logs the
    harnesses delete; kept per machine, so one machine's deleted logs don't hide another's growth. The folded footer is one gear (with the update dot)
    opening a 210 px menu beside the rail, level with it: Settings, Add machine and harns settings; a pick, a press
    outside or Escape closes it (`Popover`). `machine-sidebar` reads every connected machine every 5 minutes, and at
    once when one connects unread, into shared `usage.tokens` (`token-usage.js`); a machine that fails or goes away
    keeps its last reading. The footer draws from the same reading.
  - **Footer** (44 px): Settings (a gear, with an accent dot when an update is ready), Add machine (a server), and
    harns's Settings (the logo, a 760 px dialog from `harns-settings`: General, Sidebar, Chat, Status bar, Stats panel, Simulator,
    which write shared `harness.colors`, `harness.stats` (and `harness.stats.today`, `.limits`, `.activity`, `.models`, `.models-style`, `.models-span`, `.machines`, `.containers`, `.week`), `harness.tabs`, `harness.local-name`, `harness.sidebar`, `harness.folded-agents`, `harness.context-bar`, `harness.token-usage`, `harness.usage`,
    `herdr-chat.chat`, `herdr-chat.font`, `herdr-chat.default-view`, `herdr-chat.animation`, `herdr-chat.backdrop`,
    `harness.activity`, `harness.status`, `harness.quota` (all three bars, or none; unset, it follows the earlier `harness.quota.claude`, `.codex`
    and `.antigravity`), `harness.commands-hint` and
    `harness.simulator`). A choice between options (the colours, the sidebar's style, its context bars, where token usage
    shows, where a new agent session starts, the chat's background) is a row of picture cards, as Herdr's
    settings show layouts: each a small live drawing of what it gives, the chosen one outlined in the accent with a check,
    and what it does under them. Where a new agent session starts is grayed, its cards unclickable, while Open
    agents as a chat is off. On/off settings are switches. The chat's background is an opt-in switch (Animated background)
    over a card per scene; each card's picture is a real frame of the scene, saved by `scripts/scene-previews.mjs` (`npm
    run previews`) into `harns-settings/scene-previews.js`, and the scenes' names come from
    `src/shared/backdrop-scenes.js`, which agent-chat plays from too. Picking a scene turns the background on.
- **Tab bar** (42 px, `chrome` `#0b0d0e`, drags the window): the space's tabs as labels (the name given to the tab,
  else the conversation title its agent sets or keeps in its own files (agy's), else its terminal's name, else the program's) with the program icon, the active one underlined in the accent (2 px) with a close button;
  then +, Stats (while on), Files, Changes, Simulator (Windows and Linux), and the window buttons on Windows and Linux. While
  the right sidebar shows, its header takes +, the view buttons and the window buttons, and the tab bar ends at it. With
  Show tabs off (harns's Settings → General, shared `harness.tabs`, off by default) the bar hides altogether (checked each second): the
  sidebar switches sessions, the right sidebar's header holds the buttons while it shows, and without it the window
  is minimised, maximised and closed by the system's own keys (Win+Down, Win+Up, Alt+F4) and dragged by the brand bar.
- **Work area** (12 px padding): the shown tab, as a chat (where a new agent session starts unless its default
  view is Terminal) or as terminal cards (10 px radius, 1 px `border`, a 42 px header with the Chat / Terminal
  toggle). Stats, Files, Changes and Simulator show in the right sidebar. When narrowing the window leaves the chat
  less than 500 px, harns first hides the right sidebar, then folds the left to its logo-button rail if needed.
  Widening restores each automatically folded sidebar once the chat can keep at least 524 px with it open, including the right sidebar's
  selected view and the left sidebar's previous width. Sidebar buttons still work at the current window size.
  Double-click either sidebar's drag divider to restore that sidebar to its 340 px default.
- **Right sidebar** (`right`, at the window's right, 340 px by default, resizable from 280 to 900 px,
  `surface` with no rules or borders): a 42 px header (`right-header`, a second `harns-tabs` with `role: "right"`,
  drags the window) with +, Stats (a gauge), Files, Changes and Simulator as 14 px icons named in their tooltips, the
  one shown filled, at the left and the window buttons at the right; under it (`right-body`) the view chosen there
  (Files, Changes and the Simulator with `bare: true`, flat on the sidebar as Stats is: no card, a 32 px header without
  a rule),
  Stats when nothing else is (harns's Settings → Stats panel → Show the stats panel, shared `harness.stats`, on by
  default; off, the sidebar opens only for the other views). **Stats** (`stats`): its parts, each with its own switch
  there (all on but Containers and the week by harness), share the height equally, never less than each needs, scrolling past that;
  each is a small-capital title in `dim` with a note at its right, its content just under it and the spare room below:
  **Today** (four 20 px figures: the fresh tokens so far ("so far"), the average of the 14 days the columns show (today's included) in `muted`, agents and sub-agents working, in the working
  colour, and needing you, in `blocked` when any; under them the last 14 days' totals as 80 px columns, today's in the theme's
  brightest, the rest `muted`, each day's total in its tooltip, captioned with the first day and "today"); **Limits left** (two lines per service a machine has, from the status bar's reading: its mark and name, 11.5 px,
  then its 5-hour and 7-day windows side by side across the panel, each a small `dim` 5h or 7d, a 5 px bar draining to the
  share left in the range colours (calm until half left, its alarm by 10% left) and that share, the reset ("in 4h 48m", "in 3d 11h") in its tooltip); **Activity** (the sidebar's chart drawn with 12 px
  squares 3 px apart, as many weeks as fit, from shared `usage.activity`, which `machine-sidebar`
  keeps whether or not it shows its own; its note is the token icon and the year's total since 1 January, "764M this year"); **Models** (in its heading a button stepping through 14 days, 30 days and This year, shared
  `harness.stats.models-span`; the probe splits each slot by the model each reply names, `[fresh, cached,
  {model: fresh}]`, Codex's from its turn, Hermes's from its per-model rows (names Hermes sent to one server that, asked
  `/models`, serves a single model that is one of those names count as that model, so an alias it once used joins the real name), "?" where a log names none; models add up
  across harnesses and machines, under the names their harnesses logged, `claude-`, dates, providers, effort levels,
  quantizations and builds (`:q8_0`,
  `-unsloth-ud-iq4_xs`) and context lengths left out of the name, "Opus 5.5", "Gemini 4
  Neon": a line per model, past six or as many as its share of the height holds, the rest folded into "Other" in `dim`, the part keeping
  the same height whichever span shows, in the style Settings → Stats panel picks as cards
  (`harness.stats.models-style`): Column, the default, a 12 px column split by model 2 px apart, as tall as the legend beside
  it, each line its colour, name, and its share and tokens right-aligned; or Ranked bars, each name (116 px), a 6 px bar against the busiest and the share; each model coloured by its maker, the harness series colour that goes with it
  (Anthropic Claude Code's, OpenAI Codex's, Google Antigravity's, DeepSeek OpenCode's, the rest Pi's), a maker's later
  models lighter steps of it); **Machines** (note "N of M online"; two lines per machine, each agent and
  sub-agent counted on the machine its address names: its icon (monitor for this computer, hard drive for the rest) and
  name, a 6 px dot in the accent while connected, and "N agents · N working · N need you" at the right, in `blocked` when
  any waits, or "offline"; then, while connected, cpu, mem and (where it has one, its column kept empty otherwise) its busiest gpu as Limits' bars, from
  shared `machine.stats`, unknown past 15 s; compact, one line each: icon and name (no dot), then at the right gpu (an empty slot without
  one), cpu and mem as fixed-width two-digit shares, "07%", its agents in the tooltip). Each part has a regular and a
  compact form and takes the regular one where its equal share of the measured height holds it (`partForms`): compact,
  Today's columns are 32 px instead of 80, Limits takes one line per service (mark and name in 96 px, then both bars),
  Activity's squares are 8 px 2 px apart; **Containers** (off unless chosen; every 30 s while on, `docker ps` on each connected machine, read
  only: under each machine with Docker its line, "N running · N unhealthy" or "can't read Docker" with Docker's words in
  the tooltip, then a line per container, a 6 px dot in the accent, `blocked` while unhealthy or the working colour
  while its check starts, its name and "Up 3 hours", its image in the tooltip; compact, only the machines' lines);
  and **This week by harness** (off unless chosen: a bar per harness against the busiest, its tokens at the right). With
  no part on it says where to choose them. It redraws every 5 s.
- **Status bar** (42 px, `surface`): the shown space's machine, the focused pane's folder and its branch, that
  branch's open pull request (a PR icon in the accent, `#number` and its title, cut short; as `location.js` draws them), "N needs you" when agents on
  that machine are blocked, then Claude Code, Codex and (where installed) Antigravity and OpenCode quota bars (44 × 4 px)
  and "Ctrl Shift P commands" (the bars together and the hint are each off by default and turned on in harns's Settings, and
  the bar can be hidden).

Three themes share background `#080a0b`, canvas `#060708`, text `#dededb`, idle `#80868b` and borders `#25282b`,
and harns's Settings → General → Colours picks one (shared `harness.colors`); until one is picked, harns follows Omarchy
where Herdr has its palette, else wears Monochrome:
- **harns** (`harness-color`): the logo, teal to orange. Accent teal `#5ccfcb`, selected `#10292a`, working yellow
  `#f8c55e`, needing you orange `#ffa422`, done mint `#72cabf`.
- **Monochrome** (`harness`): grays throughout, accent `#c4c8ca`, selected `#24282b`, working near white
  `#eceeef`. Only signals keep colour: needing you (a question) red `#d88179`, done (a check, a finish) green `#6cc48a`.
- **Lively** (`harness-lively`): green to red, each agent in its own colours. Accent amber `#e9aa35`, selected
  `#2a2113`, working amber, needing you red `#d88179`, done green `#6cc48a`.
- **Omarchy** (`omarchy`): shown when Herdr has Omarchy's generated palette. Herdr reloads that palette as Omarchy
  changes the desktop theme, including its terminal colors. The layout uses it in both light and dark appearances.
  Quota and context bars run from its accent through its yellow to its red, and machine warnings and "needs you" use
  the same warning and alarm colors. Where a palette's accent, yellow and red look too alike, or its red isn't a red,
  another of its own colors stands in, so healthy, warning and critical always tell apart. Charts use its accent and
  ANSI colors without the green, which only marks "done". Selected rows use the palette's selection tint.
  The sidebar logo's five panels go from the accent sunk towards the palette's background, at the back right, to the
  accent itself at the front left (`logoEnds` in `tones.js`); Hollowfall keeps its own scarlet and green.
  `live-logo.js` draws the panels from the small SVGs in `harns-chrome/logo` and moves them with Herdr's
  `svg().animate()`, so a new theme needs nothing made for it. On a Herdr without it the logo is still.
  The sidebar's SVG agent badges take the same tint as their parent icon: muted for ordinary rows, highlighted for focus.

In Monochrome, and in an Omarchy theme whose accent is gray (harns-monochrome), orbs take the place of the logo, the
agents' bots and the spinners: the brand bar's logo is a listening wave. In the sidebar (Tree) an orb stands in for each agent's bot, and its program's logo moves off it to
the start of the card's bottom line, before the folder (on the rail, which has no such line, it stays on the orb; a
sub-agent's row shows it before its name):
while it works its own orb (one of working, searching, solving, connecting or weaving, picked from its address), while
it needs you a listening orb (the red "Needs you" stays on the right), and while it's idle or done a breathing one (the
done check stays on the right). Classic keeps its icons and shows the orbs as the right-hand marks. The spark
before a working agent's activity in the chat is that agent's orb, and Home shows a large shaping orb above its heading,
where every other theme has its logo large (`logo.js`): the five panels in its colors, always fading
in and out there.

A theme `THEME_MARKS` in `tones.js` lists can have art of its own, in files named for the theme's id (`theme-art.js`):
`agent-<id>.svg` and `sub-<id>.svg` replace the bots of agents and sub-agents, and `logo-<id>.webp` (28 px) and
`home-<id>.webp` (112 px), each with a `.still.webp`, the logo in the sidebar and on Home. Each is looked for in
`harns-chrome`'s `local/`, art kept on one computer that git ignores, then in its `theme-art/`, which harns ships, and is
harns's own when neither has it. Hollowfall ships with masks for its agents.

Each orb is a loop of 60 frames a second that
`scripts/render-orbs.py` draws from the vendored thinking-orbs engine, with round antialiased dots at twice the size
they're shown. On Herdr builds with `image(src).sprite()`, it plays from an animated WebP on the native clock.
Copies stay in step through redraws. On other builds, each state uses a still WebP, including Home's shaping orb.

What a theme file can't hold comes from `tones.js`, by the family a theme's accent names (the logo's teal is harns, a
gray is Monochrome, any other is Lively, so a mod outside harns keeps its colours): the range bars blend along from
empty to full (context, health and quota bars, the chat's context meter: harns teal → mint → yellow → orange,
Monochrome gray climbing to its whitest white `#eceeef` at 85% and only then turning red, Lively green → amber →
orange → red), the machine card's warn and full marks, the token-usage series (the logo's panels, grays, or each
agent's own) and today's column in the usage sparkline (Monochrome's whitest, else the accent), the chat backdrop's
highlights, and whether program icons show their own colours (Lively) or one tint. Settings' Monochrome card previews
only its grays, the red being an alarm rather than part of its scale. The stock OpenCode glyph uses the theme's text
color even in Lively, so it stays legible on both light and dark backgrounds. Terminal contents and code syntax keep the terminal palette.

herdr keeps the pick in `layouts/.state/`, across restarts and installs; at start the brand bar also swaps one harns
theme for the other when it doesn't match the choice (`harns-colors.js`), leaving a theme from herdr's own menu alone.
Fonts are herdr's, set in its Settings; the conversation, Home and the new session dialog can
take another in harns's Settings → Chat → Font (shared `herdr-chat.font`, `chat-font.js`): Default (herdr's), the three fonts herdr ships, a few readable ones the
system has (Segoe UI, Verdana and Georgia on Windows), or any installed font typed by name.

## How it behaves

- **Agent status**, in the sidebar: working is a ring in the theme's working colour spinning once every 900 ms;
  blocked is a "Needs you" badge (a "!" in the rail); done is a check in the theme's done
  colour; idle shows nothing open (the card's bar under the icon shows its context) and, on the rail, the same
  14 × 3 px context bar. It fills with the share used, coloured along the theme's range, or, with shared
  `harness.context-bar` `health` (Settings → Sidebar → Context bar), drains like a health bar to the share left, coloured
  the same way; hovering it gives the percentage either way. The chat's context meter under the
  reply box follows the same choice (`context-bar.js`, shared by both): with the health bar it shows a pie that starts
  full and empties (`pies/pie-<share>.svg`, the share left in steps of 5%, written by `scripts/package.py`) in the bar's
  color and "N% left", and drains in those colors, its tooltip keeping the tokens in use; with the fill, tokens used of
  the window, filling along the theme's range. On the
  rail the mark sits on the row's second line, under the icon.
  In Tree with the Health bar, a corner check or question mark accompanies the program logo when an agent finishes
  or needs you. Working agents and sub-agents keep their program logo and show a ring or an orb for activity.
  Tabs show the same spinner, or a dot for blocked and done. Where herdr has `image(src).sprite()`, the spinner in tabs,
  chat headers and the sidebar, and the pulse of the chat's activity line, are animated WebPs (`working/` in each mod,
  drawn by `scripts/render-working.py`, see `working.js`), which redraw nothing: the spinner in each theme's working
  colour, and for the pulse a veil of the background that fades over the text. Builds without sprite support use a still spinner and steady text. Other colours use a still spinner, and
  the text stays steady over a moving backdrop.
- **Context readings:** each agent's share of its model's window, from its own log, as agent-chat
  reads every session (shared `herdr-chat.context`, by address): the tokens the newest reply read,
  of the window from Claude Code's model catalog, Codex's log, Pi's model store or agy's conversation file; nothing is
  installed on the machines. Claude Code's count waits for the next reply after a compaction.
  Codex's is also read from its log's newest `token_count`, from the
  log agent-chat found for it (shared `herdr-chat.paths`); else its footer's "Context N% left",
  when `context-remaining` is one of its `tui.status_line` items and the terminal is wide enough
  for Codex to show it. A machine's readings are fetched when one of its agents
  finishes a turn, appears or goes away, or the machine comes online, and cleared while it's
  unavailable.
- **Logo:** it fades in and out while any agent is working and bobs up and down otherwise.
  Clicking it folds or unfolds the sidebar.
- **Sidebar:** clicking an agent focuses it; its right-click menu pins it (Pin to top), and pinned
  agents sit in a Pinned group on top. Each machine keeps its own order: an agent that finishes, starts needing you or is new
  moves to the top, and dragging a card onto another of the same machine puts it there.
  Reordered cards move directly to their new positions.
  Alt+Down and Alt+Up (`agent.next`, `agent.prev`) walk the agents in the list's order: Pinned, then
  each machine top to bottom. The sidebar scrolls the selected row into view when it is visible without unfolding
  closed groups.
  Alt+Shift+Down and Alt+Shift+Up jump to the next or previous machine's top
  agent, coming round past the last (`machine-sidebar.next-machine`, `.prev-machine`). Ctrl+Alt+Down and
  Ctrl+Alt+Up walk the shown agent and its sub-agents, as the list nests them and coming round at the ends
  (`machine-sidebar.next-sub-agent`, `.prev-sub-agent`), each shown in the agent's own pane (herdr's `terminal.show`),
  scrolling the selected row into view when visible without unfolding closed groups or parents.
  Clicking a sub-agent's row opens its chat or peeks at its terminal if the chat can't read it. These keys take the place of herdr's
  `pane.go` up and down, which Alt+K and Alt+J still do. Alt+Left and Alt+Right show
  the agent's Chat or Terminal (`layout.select` on the `chat-view` stack; agent-chat follows). Ctrl+Alt+B
  (`layout.toggle` on `right`, herdr's own) closes the right sidebar, its header and window buttons with it (the tab
  bar shows them while its tabs are on), and opens it again on the view it had, as Ctrl+Shift+B folds the sidebar. The
  installer moves a Ctrl+Alt+B still bound to the earlier `harns-tabs.toggle-files` to it. Ctrl+B
  (`harns-status.toggle-sidebars`: the status bar takes it, since a key command needs a shown copy and the bar stays
  when both sidebars and the tab bar are hidden) hides both sidebars for the work area alone, keeping which were open in shared
  `harns.responsive.both-hidden`, and pressed again brings those back (with none kept, the left one and the right one on
  the space's view); while both are hidden that way a space switch doesn't open the right one, and a narrow window's
  fold doesn't bring it back. A focused terminal keeps Ctrl+B: the installer adds `"ctrl-b": "terminal"` to keys.json's
  `terminal` section, unless that keystroke is bound there already, so the program gets it. Ctrl+Shift+A
  (`machine-sidebar.search-agents`) opens a dialog that searches all live agents and sub-agents across machines by
  title, parent, machine, folder or branch, jumping straight to the chosen chat. These keys are
  `layouts/harns.keys.json`; the installer adds each to keys.json's `layout:harns` section unless that keystroke is
  bound there already, and keeps the old file as `keys.json.before-install-<time>` when it changes. Without a
  keys.json (Herdr not opened yet) it adds none and says so.
  A machine's whole band (its name, and in Classic its rings) folds its agents; while folded, only those waiting on
  you or finished unseen (`blocked`, `done`) and the currently focused session (with its active sub-agent when one is
  shown) stay under the band, in Tree hung from it and in Classic in its box. Moving away from a focused idle or working
  agent removes it again, and checking or answering an attention agent removes it once you leave it. Folded machines,
  Pinned and sub-agent groups stay closed when selection changes (including Alt+Up/Down and Ctrl+Shift+A search) until
  clicked open. Settings → Sidebar →
  Show agents on folded machines (shared `harness.folded-agents`, on unless set to false) turns this off, leaving a
  folded machine with only its status mark. Parents with sub-agents fold too. Right-clicking a connected machine's
  band opens its menu: New chat… (Home, on that machine) and New terminal, in its home folder (a tab
  in its active space; a machine's home is asked once with `hc exec` and kept in shared state, `harness.machine.homes`),
  then under New terminal in, its folders (the open ones, then the remembered ones, at most 8) and, on this computer,
  Browse… for any other.
- **Details cards** (an agent's, a machine's, the token usage) hang from the row's top-right corner, 12 px out from the
  sidebar, in line with the work area's window, on the sidebar's background (`surface`): the first opens after 900 ms, and while one is up (or was, under 400 ms ago) moving to
  another row opens its card at once. A card closes 150 ms after the pointer leaves the row and the card.
- **Agent menu:** right-clicking an agent opens a menu at the pointer (`agent-menu.js` says what each item does): Open
  chat, Open terminal, Peek; Send a message… (a small box at the pointer: Enter sends it with `hc send`, as if typed in
  its terminal, and you stay where you are) and Interrupt (`hc interrupt`); Pin to top, Rename… (its tab), Copy folder
  path and New session here (Home, on its machine with its folder chosen); and Close
  session…, which closes a tab the agent has to itself (herdr
  asks) or else asks, then ends it and its sub-agents. A sub-agent's menu has Open chat, Peek, the two to talk to it, and Close.
  Opening it closes the row's details card, which stays shut until the pointer leaves the row.
- **Agent card:** resting on an agent's card opens a 340 px card beside the
  sidebar, level with it: the agent's name, program and machine; its status, for how long
  and its turn; its space and tab, full folder and branch; the context used as a bar; and
  its sub-agents, each with its status and for how long. Not while a card is being dragged.
- **Machine card:** resting on a machine's band opens a 340 px card level with it,
  beside the sidebar. Each part is a title (icon, name) and rows of label, a 148 px bar and the
  value, in fixed columns: CPU load and temperature (cores, threads and load averages under
  them), memory used, each GPU's load, VRAM, temperature and power against its limit (NVIDIA,
  through `nvidia-smi`; a GPU with no live readings is left out), each disk's use, and the
  motherboard. Bars are the accent, then the theme's warn and full colours (`tones.js`) when high and when near
  full: use from 80% and 95%, temperatures from 70 and 85 °C, power from 85% and 98% of its
  limit. It's read on the machine when the card opens and every 3 s while it's in use
  (Python 3 on Linux and macOS, PowerShell on Windows, where the CPU temperature needs
  administrator rights, so the card leaves it out).
- **Rings:** CPU, RAM and GPU are read every second and redrawn when a whole percentage changes; hover one for its
  percentage. A ring stays empty until its first reading arrives, and empties 15 s after the last.
- **Usage meters:** Claude's, Codex's and Antigravity's limits belong to the account, so the bars show one
  reading per service on every machine, from the service itself: Anthropic's OAuth usage
  endpoint with Claude Code's login, `codex app-server`'s `account/rateLimits/read`, and `agy usage --json`
  (the limits of its Gemini models; those for the Claude and GPT models it offers are in the tooltip). Each
  reading replaces the last (kept in shared `machine.usage` across restarts), so a usage reset
  shows at once. They're read when herdr starts, 2 s after a turn ends (seen in herdr's agent
  list: Claude Code's turn reads Claude, Codex's Codex, agy's Antigravity, Pi's the first two) and every 15 minutes, for
  use outside herdr. They're asked on this computer, or on the first ready machine where the
  service is installed and signed in. A window past its reset reads 100% left, draining nothing until it is used; a service signed out
  everywhere says so in the tooltip. A machine that's away keeps its service's last reading;
  Antigravity's bar isn't shown where no machine has agy.
- **Tab bar:** click selects, double-click renames, drag reorders, right-click opens the
  tab menu, the scroll wheel moves between tabs. Stats, Files, Changes and Simulator pick what the right sidebar shows
  (clicking the one shown goes back to Stats, or closes it from Stats), remembered per space. + opens the new session dialog. Clicking a tab, or a row in the sidebar, leaves Home.
- **Queue a chat reply:** with focus in the reply box, Alt+Enter queues the message and its images while the agent is
  working, or sends immediately if the agent is idle. Away from the reply box, Herdr uses its usual Alt+Enter binding.
- **Home** (the work area's `home` screen, from the brand bar's home button, and shown by itself while no space is
  open): the chat's backdrop scene with its scene button, and centred over it "What should we work on?" (34 px),
  then a 680 px card (radius 10, 1 px `border`, `surface` at 95%): the box (13 px, "Describe a task or ask a
  question"), and under it a bordered + (New worktree… and Open worktree…, the shipped `worktree` dialog, for the active
  space), the agent pill (its icon and name; a menu of the agents `knownAgents({on})` finds installed there, herdr's
  most picked first, then a plain Terminal, which swaps the box for a dimmed note since a terminal gets no message,
  keeping what was typed for the next agent; defaults to the latest used agent kept in shared `harness.home.agent` when
  installed there, else the first installed agent) and a round send button in the accent. Under the card, two bordered chips open
  menus: the machine (`machines()`; one not connected is disabled) and the folder (where that machine's terminals are,
  the focused one first, then its spaces' folders, then the ones remembered there; Choose… opens the system picker on
  this computer only). Each showing starts over on the active space's machine. The box is the
  chat's reply box (agent-chat's `message-box.js`): paste or drop images, see and remove them, and type `/` (or the
  agent's own trigger) for its skills and the commands that work in a first message. Enter or the send button first
  puts the images on that machine (`place-image.py`, in `harns/files/new-chat` under its state folder, kept 30 days),
  then runs one `tab.new` (in the space on that machine that holds the folder) or `space.new` with the agent as `argv`
  and the message as `task`, or in the agent's own option where it has one (Codex's `--image`, OpenCode's `--prompt`,
  Antigravity's `--prompt-interactive`). The text and images stay in the box until the tab is open, so a failed upload
  or start loses nothing; ↑ in the empty box brings the last message back. What's typed is kept as a draft, shared with
  the + dialog. The tab stays unnamed so the agent titles it, and the work area comes back. So does any other tab being shown.
- **New session dialog** (the tab bar's +): Home's quick form, the same card and box in a dialog that grows with its images and
  skill menu; Esc closes the menu, then the dialog.
  The tab bar's starts in the active space's machine and focused folder, with only the agent to choose; a machine's
  starts on that machine, with its folders and agent to choose.
- **Remembered folders:** shared `harness.home.folders`, up to 8 per machine (`@local` for this computer). The sidebar
  adds each folder it sees open on a machine, Home and the dialog move the folder they start in to the front, and the
  oldest not open goes first; `shared.json` keeps them across restarts.
- **Simulator** (Windows and Linux; setup below): one Android emulator per session (tab), shared by its sub-agents.
  On Windows and on Linux under Hyprland, the panel shows the focused session's emulator's own window over its screen
  area; on other Linux desktops each emulator has its own window, with the panel's controls the same. Docked, it's at the
  device's aspect ratio, so it draws and takes input natively; the other sessions' keep
  running, hidden. It hides with its view of the right sidebar, while one of herdr's popups is open, and when
  herdr minimizes; it follows the window as it moves or resizes. A session without one gets
  Start (a free virtual device, or a copy of one); the header pops the emulators out into
  their own windows and back, restarts this session's (a shutdown, then a cold boot with
  `-no-snapshot-load`, so it doesn't resume Stop's snapshot) and stops it; both wait while one
  runs. Every 30 s, each shared emulator is looked for in its machine's `adb devices`; a missing
  or offline one is connected again, or its tunnel opened again. A share that couldn't be set up
  keeps its error showing and is tried again after 30 s, then twice as long each time, up to
  10 min. Errors in one round are shown and the next round still runs. Closing a tab stops its emulator and
  keeps the device. A session on another machine has its emulator shared there, shown as the
  machine's name in the header, with × to stop. Emulators start with the specs in
  `emulator.json` (by default 4096 MB, 4 cores, `-gpu host`; a
  device listed by name under `devices` gets its own) under the person's own, from
  `harness.json`'s `emulator` key (same shape; installs don't overwrite it), read again at each
  start. They're passed as `emulator` flags so they apply to every copy of a device too: memory
  and cores only as whole numbers, gpu as one word, anything else left out and named in the
  status. The title's tooltip shows them.
- **Status bar:** the pull request comes from the GitHub CLI (`gh pr view` in the focused pane's folder, on its machine),
  kept per machine, folder and branch and asked again when one changes or after 3 minutes; it shows only while open,
  and not where gh is missing or not signed in. Hovering it gives its full title; a click opens it in the browser.
  Each quota bar shows the 5-hour window and switches to 7 days while hovered, coloured along the theme's range; the tooltip gives the
  reset time. The last item opens the command palette. The bar draws again only when what it shows changes: herdr's
  data and shared state it reads, a pull request read landing, and once at the moment a quota window resets.

## Built from

- **Layout** `layouts/harns.json`, cloned from `main`: root `row` (`titlebar:
  none`, theme `harness`, `terminal_padding [14, 12]`) → `sidebar` row with `sidebar-content` (the `brand`
  block, `sidebar-lists` column with the `agents` block, and `sidebar-footer` block) and `sidebar-divider`;
  `work` column [`tabs` block,
  `main-stack` stack of the `work-body` row [`chat-view` stack of `chat-panel` and `terminal-panel`] and the `home`
  block (agent-chat with props `{ role: "home", backdrop: true }`), `status` block]; and `right` row with
  `right-divider` and `right-content` (the `right-header` block and the `right-body` stack of `stats`, `files`,
  `changes` and `simulator`).
- **Mods:**
  - `harns-chrome`: the brand bar, footer (`{ footer: true }`) and drag dividers (`{ divider: "sidebar" }` or
    `{ divider: "right" }`). The brand watches the window width for automatic folding. The dividers resize and reset
    the sidebars. The brand opens Home (`open-home.js`), and the footer opens the shipped `machine-add`.
  - `machine-sidebar`: the agents list, its machine cards and context bars. Calls `setAgentOrder`, `pane.focus` and
    `terminal.peek`. With `{ loginBar }` it is the bar for logging in to a machine. Its ordering (`agent-order.js`), ring
    row (`machine-metrics.js`), probes, icons and rings (`stats/`) are built in from the repository's `src/shared` and `core/`.
  - `harns-tabs`: the tab bar, and with `role: "right"` the stats sidebar's header; opens the new session dialog and
    uses the shipped `menu`.
  - `harns-stats`: the stats sidebar's parts (`stats.js` works out their numbers, `stats-parts.js` lists them for Settings and gives each what to draw; the phone app uses both). A render
    has 50 ms: it reads shared `usage.tokens` (a year of quarter hours, copied whole on each read) once, works its
    figures out again only for a new reading (`at`) or a new day, and `steady.js` keeps `usage.activity` the same object
    while it holds the same days, so the chart is laid out again only when they change.
  - `emulator`: the Simulator panel. herdr draws with DirectComposition, which covers
    child windows, so `harns-dock` (built once from `dock.cs` with Windows' own `csc.exe` into
    `cache/emulator/`) makes each emulator's window a borderless popup owned by
    herdr's, just above it. The mod writes the screen area, as gaps from the window's
    bottom-right corner, to `cache/emulator/dock-state.txt` only when it changes; the
    helper follows herdr's window through WinEvent hooks and, after a click or key press in
    herdr, asks `herdr-app status` whether an overlay is open. Nothing runs per frame. The
    state also names the emulator to show and every other one, which it keeps hidden.
    Sessions are tabs (`focused().tab`); their emulators are kept in localStorage `owners`.
    For a session on another machine, the mod writes `~/.config/harness/devices` there (each
    terminal of the tab, its panes' and the sub-agents under them from `terminals()` `parent`,
    and the emulator's serial there) and installs `adb.sh` as `~/.local/bin/adb`, which sets
    `ANDROID_SERIAL` from `HC_TERMINAL_ID` and filters `adb devices`. What differs by system is in `windows.js`
    (PowerShell, Windows' OpenSSH, `harns-dock`) and `linux.js` (`sh`, forwards on herdr-core's ssh connection or OpenSSH, `setsid`). On Hyprland,
    `dock-hyprland.py` (Python 3) reads the same state file: while it runs, a window rule (`harns-simulator`) opens
    every `Emulator`-class window floating and borderless on the hidden workspace `special:harns-simulator`, so one
    never tiles beside herdr or takes its maximized place; the shown one is brought onto herdr's workspace over the
    panel, checked against where it really is every 100 ms through Hyprland's socket, and hidden while herdr's own
    socket says an overlay is open. `quit` turns the rule off and gives the windows back.
  - `harns-status`: the status bar. It also collects the stats: a built copy of the shared machine code
    (`machine-data.js`) publishes shared `machine.stats`, `machine.usage` and `machine.local-label`, each only when what
    it shows changes (`machine.stats` also every 5 s while it holds still, and as soon as a probe runs late, so it stays
    fresh).
  - `harns-toast`: the notifications (the layout's `toast`), herdr's own toast with its dot in the alert's colour: green
    when an agent finished, the alarm colour when one needs you (`tone.js`: from the title, else the status of the agent it goes
    to, else the level), the theme's colours for the rest.
  - `agent-chat` ([the herdr-chat layout](../herdr-chat/RECIPE.md) too): the chat panel and the pane header with the
    toggle. With `{ role: "home" }` it draws Home and with `{ role: "new" }` the new session dialog (`home.js`; what it
    offers and runs is `home-plan.js`), trusting `knownAgents({on})`'s `installed`, which herdr checks in the shell
    agents start in, so tools on an interactive-only `PATH` count. The chat block passes it `backdrop: true`. Animated background offers three dimmed scenes: sharks, night sky, and rain. Herdr plays the pre-rendered clips as native sprites at 12 fps and uses
    still frames if the sprite API is unavailable. The scene is dimmer behind a conversation. Its button is on
    Home and in chat wherever there is 150 px beside the reply column. It cycles through the scenes and No background. The square 480 × 480 clips are scaled to cover the whole pane (at the pane's width on a landscape pane, cropped evenly at the top and bottom, which keeps the animals at the size they were drawn) and run behind the header and the reply area. The header is solid `background` over it, and the list fades into the header's bottom edge over 32 px while messages are out of sight above (eased from solid at the top, in half-pixel bands, so a row cut off at the edge never shows a sliced line); the scene also fades into `background` at the pane's bottom edge, over 32 px, a step of `background` per pixel (herdr's `bg` takes flat colors only). The list's end leaves 32 px empty, so the newest line clears the reply area.
  - Shipped: the `changes` block; `machine-add`, `menu` and
    `worktree` as overlays; icons from `pane`, `files` and `changes`.
- **Programs it runs** through `exec(..., {on: machine})`: per platform
  (`platforms.js`) a PowerShell or Python 3 stats probe every second, the
  account probe above (an HTTPS request to Anthropic and a short-lived `codex app-server`),
  `nvidia-smi`, `uname -s` and `hostname`. Context bars take what agent-chat read from each
  session's log, and Codex's logs (a small Python read of each one's newest `token_count`),
  else their footers with `hc read`. Token usage runs `TOKEN_PROBE`
  (`token-usage.js`, Python 3, `python3` then `python`) on each machine: Claude Code's `projects/**/*.jsonl` (each
  reply's `usage` once per message and request, `CLAUDE_CONFIG_DIR` honored), Codex's `sessions/*/*/*/*.jsonl` (the
  growth of `total_token_usage`, `CODEX_HOME` honored), OpenCode's `opencode.db` `message` table and Pi's
  `~/.pi/agent/sessions`, over the last 15 days, into quarter-hour UTC slots the app splits into local days. What it
  read is kept in `~/.cache/harns/token-usage.json` by file size and time, so later runs read only changed logs.
- **Art:** Monochrome's orbs from thinking-orbs 0.3.2 by Jakub Antalik (MIT; `core/orbs/thinking-orbs`, rendered
  to `src/shared/orbs`, its LICENSE travelling with each mod that shows them); the logo's panels in `harns-chrome/logo`, tinted and moved by `live-logo.js`; monochrome SVG icons
  (Lucide, and harns's own: the bots, question mark, padded spinner) in each mod's `icons/`, from the
  repository's one set in `core/icons`; the stats icons and rings in `machine-sidebar/stats`; system icons in `machine-sidebar/os` (Simple Icons, CC0; see its
  SOURCES.md), a generated spinner, Windows
  window buttons among the icons, program icons in `brand-assets/` and `programs.json`. `brand-assets/pi.svg` is Pi's
  own logo, `apps/p2/public/icons/favicon.svg` from `badlogic/pi-mono` (MIT) unchanged: tinted where harns tints
  program icons, in its colours on Home.

## Simulator setup

The panel needs the Android SDK's `emulator` and `platform-tools` and one virtual device on this computer, and says
what's missing. Sessions on other machines need only `adb` there; on Windows, ssh to them with a key too (Linux reuses herdr's
connection).

- **Windows:** Android Studio installs the SDK in `%LOCALAPPDATA%\Android\Sdk`; create a device in its Device Manager.
- **Linux** (the SDK in `~/Android/Sdk`, or `ANDROID_HOME`):
  1. A JDK 17 or newer, for `sdkmanager` and `avdmanager` only: `mise install java@temurin-21`, or the distribution's
     OpenJDK.
  2. Google's command-line tools, `commandlinetools-linux-*_latest.zip` (developer.android.com/studio, "Command line
     tools only"), unpacked as `~/Android/Sdk/cmdline-tools/latest`.
  3. With `JAVA_HOME` set: `sdkmanager --licenses`, which the person accepts (Google's license), then
     `sdkmanager --install platform-tools emulator "system-images;android-35;google_apis;x86_64"`.
  4. `avdmanager create avd -n harns_phone -k "system-images;android-35;google_apis;x86_64" -d pixel_8`.
  5. KVM: `/dev/kvm` readable and writable by the person (most distributions: the `kvm` group).
- **Expo:** `npx expo start --android` (Expo Go or an installed dev build) needs only `adb`. `npx expo run:android`
  builds locally, so the agent's shell needs `ANDROID_HOME`, `JAVA_HOME` and `$ANDROID_HOME/platform-tools` on `PATH`.

## Watch out

**What it accesses:**

- runs programs on this computer and on connected machines (`exec(…, { on })`): a PowerShell
  or Python 3 stats probe every second, `nvidia-smi`, `uname -s`, `hostname`, `hc read`, and
  for the usage meters a short-lived `codex app-server` and `agy usage`;
- with the Simulator panel open on Windows: the Android SDK's `emulator` and `adb` on this
  computer, `csc.exe` once to build `harns-dock`, and that helper while emulators are docked
  (it hooks herdr's window and mouse/keyboard release events only to place the device window
  and notice herdr's popups; it reads no input content);
- with the Simulator panel open on Linux: the SDK's `emulator` and `adb`, and on Hyprland `python3` running
  `dock-hyprland.py` while emulators are docked (it talks only to Hyprland's and herdr's sockets, to place the device
  window and notice herdr's popups, and adds and removes its one window rule);
- for each session on another machine with a running emulator: an SSH reverse tunnel to that
  machine, bound to its localhost: on Linux a forward added to herdr-core's own ssh connection (`ssh -S <its
  socket> -O forward -R 127.0.0.1:<port>:127.0.0.1:<emulator adb port>`, found from herdr-core's ssh clients in
  `ps`, cancelled with `-O cancel` and remembered in the mod's localStorage until then), else OpenSSH (Windows' own
  there) `ssh -N -R …`, `adb connect` / `adb disconnect` there, and two files there:
  `~/.local/bin/adb` (harns's `adb.sh`, never over an `adb` that isn't its own) and
  `~/.config/harness/devices`; on this computer, copies of a virtual device in
  `~/.android/avd` when more sessions need one;
- reads Claude Code's login (`~/.claude/.credentials.json`, or the `Claude Code-credentials`
  keychain item on macOS) and sends its token only to Anthropic's usage endpoint,
  `https://api.anthropic.com/api/oauth/usage`. That request, `codex app-server` and `agy usage` are its only
  network use beyond herdr's own machine connections;
- reads the agents' own session logs, settings and model catalogs (for the chat, the context bars and the line
  under the reply box). OpenCode's replies, reasoning and tool results come from its ordered SQLite message parts,
  or from inline content in older sessions. Harns also reads files and Markdown
  shown in the Files panel (images beside a Markdown file are read from its machine; web images
  show as links and are never fetched);
- reads `harness.json` in the Herdr home for an optional nickname, and keeps its readings in
  shared `machine.*` values.

The installer writes only in the Herdr home. Over an older install it carries the renamed mods' saved state (`data/<name>`) and the
keys bound to their commands to the new names (`machine-agents` is `machine-sidebar`, `workspace-status-machine` is
`harns-status`, `harness-files` is `markdown-files`, `harness-simulator` is `emulator`, `herdr-chat` is `agent-chat`,
and the other `harness-*` are `harns-*`), then removes the old copies (one another installed layout still uses stays), the mods harns no longer has (`machine-stats`, `machine-metrics`,
`machine-new-menu`, `harness-pane`) and the caches only they wrote.

**Notes for building it:**

- herdr's `fs.writeFile` writes binary data as an empty file while reporting success (text is
  written whole), and its `Buffer` encodes bytes to base64 as an empty string. `markdown-files`
  saves images for `image()` by checking each copy reads back whole and, when it doesn't,
  writing it as base64 text (its own `toBase64` in `bytes.js`) for PowerShell, else Python 3
  or `base64`, to decode beside it.
- Each herdr mod reads only its own folder, so this folder's `mods/` is built: the repository keeps each mod's source
  in `src/`, and `scripts/package.py` copies it here with what it uses from `src/shared` and `core/`, so every mod works alone:
  - code it imports but doesn't have (`./layout.js`, `../hash.js`), then what that imports: the layout helpers, the
    hash, the mermaid engine (`diagrams.js`, Files' and the chat's), the machine probes, `details.js`,
    `machine-metrics.js` and `machine-data.js`;
  - the icons it loads from its own `icons/` (`mods/<mod>/icons/<name>.svg`): those it names, each choice where it picks
    one, and the whole set where it builds a name it doesn't spell out;
  - for `machine-sidebar`, the stats icons and rings (`stats/`).
  Edit `src/` and run it; `npm test` stops while a built copy is stale, then tests the built mods, and checks that no
  mod names a picture it doesn't have or one in another of these mods.
- The chat and the toggle need agent-chat; without it those blocks show errors. It's one of this folder's mods, and the
  installer installs it with the rest (`--no-chat` leaves an installed copy as it is).
- Context readings come from the agents' own logs, read where the agents run: nothing is installed on a machine for
  them, so a machine can't be left without. A reading is known only once a reply records its usage; keep it unknown
  rather than 0%. Claude Code's own percentage is of the window it compacts at, which can be smaller than the
  model's (an account setting it reports only to its status line); the bar is the model's window, from Claude
  Code's model catalog, the same measure for every harness. The usage meters need only a machine where Claude Code, Codex or agy is signed in. Claude's usage
  comes from Anthropic's OAuth usage endpoint with the `anthropic-beta: oauth-2025-04-20`
  header.
- Other machines need Python 3. GPU rings read NVIDIA cards through `nvidia-smi`; other vendors
  go in `gpus.js` (the repository's `core/probes/gpus.js`), which has an entry for each.
- The installer is `scripts/install.py`; `install.sh` runs it with the first Python 3 that
  starts (on Windows, `python3` can be the Store placeholder), so install logic belongs in
  `install.py`.
- `markdown-files` replaces herdr's `files` block (same block id, so its clicks survive). It is
  herdr's Files plus a Markdown view, and `vendor/pele` comes from `npm run vendor:pele`. Don't
  edit the vendored copy. With props `{ file }` it is a viewer for that one file. Clicking a
  Markdown or `.mmd` file in the tree opens it as that viewer in a floating window (`openOverlay`
  `kind: "window"`, key `markdown-files-doc`: one at a time, reopened where it was dropped), headed
  by the file's name with Preview/Source and ×; the panel stays on its folder. Other files preview
  in the panel, with ← back. A file a chat reply links to (`agent-chat`, its file chips) opens in the same window.
- Sizes are read from the `sidebar` node's width: below 160 px every sidebar mod draws
  its rail. `machine-sidebar` draws the rail from the same rows as the open list, each in its open box with
  its icon alone and centred, so every row stays level as the sidebar folds, in either style: a machine's header icon as
  open (Tree: server or laptop; Classic: its system's, with its CPU ring for the rings row), sub-agents and terminals
  included, and a machine without agents a mark in its 26 px (a dash; a spinner while connecting; a cross offline).

## Done when

- `herdr-app check` passes for every mod and `herdr-app status` shows no errors.
- On Windows and on Linux under Hyprland, Simulator starts a virtual device inside the panel; the + menu shows over
  it, and Files hides it. On other Linux desktops it starts in its own window. Two sessions on another machine each get their own emulator: `adb devices`
  in each lists only its own, a sub-agent's lists its session's, and closing a tab stops its
  emulator.
- Each connected machine has a group with its agents under it (in Classic, with live CPU, RAM and GPU rings),
  and dragging a band reorders the machines; a working agent spins and the logo fades.
- Past sessions, opened, lists every machine's sessions newest first, without the ones open as agents; clicking one
  reopens it on its machine, in its folder, and a machine that went offline keeps its list, dimmed. Sub-agents started
  with `hc run` fold under the session that started them once they close.
- Folding the sidebar leaves icons, rings and statuses centered in the rail, each level with its row in the open list.
- Folding a machine keeps only its blocked and unseen done agents in view; checking one removes it and leaves the
  machine folded, and Settings → Sidebar can turn this off.
- The status bar names the focused pane's machine, folder and branch, links the branch's open PR, and fills the quota
  bars.
- A new Claude Code tab opens on its chat, unless the default view is Terminal, and toggles to Terminal from its
  header.
- Running the installer installs agent-chat with the rest and removes the retired mods; running it again leaves no
  layout backup behind.
