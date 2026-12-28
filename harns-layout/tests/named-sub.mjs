import { readFileSync } from 'fs';

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

/** The machine sidebar's named.js with herdr answered by an empty desktop, its session-title import pointed at the file beside it. */
async function load() {
  const dir = new URL('../layouts/harns/mods/machine-sidebar/', import.meta.url);
  globalThis.herdrNamed = { shared: () => ({}), terminals: () => [] };
  const code = readFileSync(new URL('named.js', dir), 'utf8')
    .replace(/import \{ shared, terminals \} from "herdr";/, 'const { shared, terminals } = globalThis.herdrNamed;')
    .replace('"./session-title.js"', JSON.stringify(new URL('session-title.js', dir).href));
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const { namedSub } = await load();
const claude = { name: 'claude', key: 'claude' };
const sub = extra => ({ address: 'hilltop/t9', parent: 'hilltop/t1', program: claude, name: 'w-ripple', template: 'worker', ...extra });

check('the harns.title label wins over the terminal name', namedSub(sub({ labels: { 'harns.title': '[W] Ripple importer' } }), []), '[W] Ripple importer');
check('the label wins over a terminal title too', namedSub(sub({ title: 'Fix the importer', labels: { 'harns.title': ' [T] Ripple e2e ' } }), []), '[T] Ripple e2e');
check('without a label it is named as before (here by its template)', namedSub(sub({}), []), 'worker');
check('a blank label is ignored', namedSub(sub({ labels: { 'harns.title': '  ' } }), []), 'worker');
check('a helper terminal with a label goes by the label', namedSub({ address: 'hilltop/t8', parent: 'hilltop/t1', name: 'build', labels: { 'harns.title': '[S] Build' } }, []), '[S] Build');

if (failed) process.exit(1);
