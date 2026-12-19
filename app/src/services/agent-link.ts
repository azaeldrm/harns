/** The link that opens an agent's screen from outside harns (a notification, Hoxus), whatever its machine's name holds. */
export const agentLink = (machineId: string, address: string) => `harns://agent/${encodeURIComponent(machineId)}/${encodeURIComponent(address)}`;
