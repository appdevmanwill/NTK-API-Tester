'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { root, requireFreePort, waitForHealth, applicationProcess, stopOwnedProcess } = require('./local-runtime.cjs');
const kind = process.argv[2];
const ports = { backend: 43001, frontend: 45173 };
let child;
async function main() {
  if (!Object.hasOwn(ports, kind)) throw new Error('Choose backend or frontend.');
  await requireFreePort(ports[kind]);
  const keyDirectory = path.join(root, 'test-results', 'verification-key');
  fs.mkdirSync(keyDirectory, { recursive: true });
  fs.writeFileSync(path.join(keyDirectory, '.ntk-verification-owned'), 'synthetic verification storage\n');
  const env = {
    PORT: String(ports.backend), NTK_BIND_HOST: '127.0.0.1', NTK_DB_PATH: ':memory:',
    NTK_ENCRYPTION_KEY_PATH: path.join(keyDirectory, '.encryption-key'),
    NTK_ALLOWED_ORIGINS: 'http://127.0.0.1:45173', NTK_ALLOW_BASEURL_OVERRIDE: '',
  };
  if (kind === 'frontend') await waitForHealth('http://127.0.0.1:43001/api/health');
  const startedAt = Date.now();
  child = applicationProcess(kind, env, ports[kind], kind === 'frontend' ? 'verification' : undefined);
  child.once('error', () => { console.error(`Unable to start isolated ${kind}.`); process.exitCode = 1; });
  child.once('exit', (code) => { process.exitCode = code ?? 1; });
  await waitForHealth(`http://127.0.0.1:${ports[kind]}/api/health`, 60000, () => child.exitCode !== null);
  console.log(`Isolated ${kind} health ready in ${Date.now() - startedAt}ms.`);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stopOwnedProcess(child));
main().catch(error => { console.error(error.message); process.exitCode = 1; });
