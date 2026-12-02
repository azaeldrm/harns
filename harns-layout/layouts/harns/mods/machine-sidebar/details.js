import { platformOf, runOn } from './platforms.js';
import { COMMANDS, normalized } from './details-probe.js';

export { nvidiaGpu, normalized } from './details-probe.js';

/** The details of a machine (null: this computer), or { error }. */
export async function machineDetails(machine) {
  try {
    const platform = await platformOf(machine);
    const result = await runOn(machine, COMMANDS[platform]());
    if (result.code !== 0) return { error: platform === 'windows' ? 'Details unavailable' : 'Details unavailable · Python 3 required' };
    return { ...normalized(JSON.parse(result.stdout.trim())), at: Date.now() };
  } catch { return { error: 'Details unavailable' }; }
}
