/** One `"id, load"` line (probes/gpus.js's gpuLines) as `{ id, load }`, the load a number or null: how every machine card reads them. */
export function gpuLoad(line) {
  const [id = '', load] = String(line).split(',').map(s => s.trim());
  return { id, load: load && Number.isFinite(Number(load)) ? Number(load) : null };
}
