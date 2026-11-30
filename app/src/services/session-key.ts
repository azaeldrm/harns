/** One key per live session across harns (chat views, Past, sub-agent matching): `machine/address@created`. */
export const sessionKey = (machineId: string, address: string, createdMs: number) => `${machineId}/${address}@${createdMs}`;
export function parseSessionKey(key: string): { machineId: string; address: string; createdMs: number } | null {
  const m = /^([^/]+)\/([^@/]+)@(\d+)$/.exec(key);
  return m ? { machineId: m[1], address: m[2], createdMs: Number(m[3]) } : null;
}
