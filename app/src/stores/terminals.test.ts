import { useTerminals, withLogged } from "./terminals";

const state = (created: number) => ({ seq: 1, terminals: { t9: { address: "t9", created_ms: created, name: "tbx-root" }, t2: { address: "t2", created_ms: 5 } } });

describe("logged titles on the terminals", () => {
  beforeEach(() => useTerminals.setState({ byMachine: {}, logged: {} }));

  it("a title goes on the terminal it was read for, not on a later one at the same address", () => {
    const titles = { t9: { title: "Orchestration Plan", createdMs: 100 } };
    expect(withLogged(state(100), titles).terminals.t9.loggedTitle).toBe("Orchestration Plan");
    expect(withLogged(state(200), titles).terminals.t9.loggedTitle).toBeUndefined();
  });

  it("only the terminals whose title changes are new objects; none changing keeps the state", () => {
    const s = state(100), titles = { t9: { title: "Plan", createdMs: 100 } };
    const next = withLogged(s, titles);
    expect(next.terminals.t2).toBe(s.terminals.t2);
    expect(withLogged(next, titles)).toBe(next);
  });

  it("titles read before or after the terminals arrive both apply, and a fresh list from hc keeps them", () => {
    useTerminals.getState().setLogged("m", { t9: { title: "Plan", createdMs: 100 } });
    useTerminals.getState().set("m", state(100));
    expect(useTerminals.getState().byMachine.m.terminals.t9.loggedTitle).toBe("Plan");
    const before = useTerminals.getState().byMachine;
    useTerminals.getState().setLogged("m", { t9: { title: "Plan", createdMs: 100 } });
    expect(useTerminals.getState().byMachine).toBe(before);
    useTerminals.getState().setLogged("m", {});
    expect(useTerminals.getState().byMachine.m.terminals.t9.loggedTitle).toBeUndefined();
  });
});
