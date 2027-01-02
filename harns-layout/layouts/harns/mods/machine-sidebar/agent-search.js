/**
 * Builds the searchable list of live agents and sub-agents (in sidebar order: machines, then each machine's agents
 * with their live sub-agents depth-first underneath) and filters/ranks them for the Ctrl+Shift+A agent search dialog.
 */
export function buildAgentSearchItems({
  agents = [],
  terminals = [],
  machines = [],
  spaces = [],
  panes = [],
  titles = null,
  localLabel = "This computer",
  namedSession,
  namedSub,
  folderName,
  kidsOf,
  kidStatus,
}) {
  const listed = new Map(agents.map(a => [a.address, a.status]));
  const paneById = new Map(panes.map(p => [p.id, p]));
  const spaceById = new Map(spaces.map(s => [s.id, s]));
  const termByAddr = new Map(terminals.map(t => [t.address, t]));
  const machineNames = new Map(machines.map(m => [m.name ?? "", m.name ?? localLabel]));
  const machineOf = addr => (addr.includes("/") ? addr.split("/")[0] : "");
  const labelOf = host => machineNames.get(host) ?? (host || localLabel);

  const items = [];
  const walkKids = (parentAddr, parentTitle, parentMachine, parentFolder, parentBranch) => {
    for (const k of kidsOf(parentAddr)) {
      const host = machineOf(k.address);
      const machine = labelOf(host) || parentMachine;
      const folder = folderName(k.cwd) || parentFolder;
      const branch = k.branch || parentBranch;
      const title = namedSub(k, terminals, titles) || k.program?.name || k.address;
      const programName = k.program?.name ?? "";
      items.push({
        address: k.address,
        title,
        parentTitle,
        machine,
        isLocal: !host,
        folder,
        branch,
        program: k.program ?? null,
        status: kidStatus(k, listed),
        isSub: true,
        pane: null,
        searchText: [title, parentTitle, machine, folder, branch, programName, k.address].filter(Boolean).join(" ").toLowerCase(),
      });
      walkKids(k.address, parentTitle, machine, folder, branch);
    }
  };

  for (const a of agents) {
    const pane = a.pane ? paneById.get(a.pane) : null;
    const space = a.space ? spaceById.get(a.space) : null;
    const tab = space?.tabs?.find(t => t.id === a.tab);
    const term = termByAddr.get(a.address);
    const source = pane ?? term ?? a;
    const host = machineOf(a.address);
    const machine = labelOf(host);
    const cwd = pane?.cwd ?? term?.cwd ?? a.cwd ?? "";
    const folder = folderName(cwd);
    const branch = pane?.branch ?? term?.branch ?? a.branch ?? "";
    const title = namedSession(source, a.address, terminals, undefined, titles) || source.program?.name || folder || tab?.name || a.address;
    const programName = (a.program ?? source.program)?.name ?? "";
    items.push({
      address: a.address,
      title,
      parentTitle: "",
      machine,
      isLocal: !host,
      folder,
      branch,
      program: a.program ?? source.program ?? null,
      status: a.status ?? "idle",
      isSub: false,
      pane: a.pane ?? null,
      searchText: [title, machine, folder, branch, programName, a.address].filter(Boolean).join(" ").toLowerCase(),
    });
    walkKids(a.address, title, machine, folder, branch);
  }
  return items;
}

/**
 * Filters `items` by space-separated case-insensitive `query` terms and ranks title prefix matches ahead of title
 * substring matches ahead of metadata matches, preserving original order within each rank.
 */
export function filterAgentSearch(items, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return items;
  const terms = q.split(/\s+/).filter(Boolean);
  const matched = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!terms.every(t => item.searchText.includes(t))) continue;
    const title = item.title.toLowerCase();
    const rank = title.startsWith(q) ? 0
      : title.includes(q) ? 1
      : terms.every(t => title.includes(t)) ? 2
      : 3;
    matched.push({ item, rank, index: i });
  }
  matched.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return matched.map(m => m.item);
}
