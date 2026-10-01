'use strict';
const { spawn } = require('node:child_process');
const { requireFreePort, waitForHealth, applicationProcess, stopOwnedProcess } = require('./local-runtime.cjs');
const mode = process.argv[2] || 'all';
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) stopOwnedProcess(child);
  process.exitCode = code;
}
function own(child) {
  children.push(child);
  child.once('error', () => stop(1));
  child.once('exit', code => { if (!stopping) stop(code ?? 1); });
}
async function main() {
  if (!['all', 'backend', 'frontend'].includes(mode)) throw new Error('Unknown launch mode.');
  if (mode !== 'frontend') await requireFreePort(3001);
  if (mode !== 'backend') await requireFreePort(5173);
  const env = { NTK_BIND_HOST: '127.0.0.1', PORT: '3001' };
  if (mode !== 'frontend') own(applicationProcess('backend', env, 3001));
  if (mode !== 'backend') {
    await waitForHealth('http://127.0.0.1:3001/api/health', 60000, () => stopping);
    own(applicationProcess('frontend', env, 5173));
    await waitForHealth('http://127.0.0.1:5173/api/health', 60000, () => stopping);
    console.log('Open http://127.0.0.1:5173. Keep this window open; Ctrl+C stops the app.');
    if (mode === 'all' && process.platform === 'win32' && !process.argv.includes('--no-browser')) {
      const opener = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', 'http://127.0.0.1:5173'], { stdio: 'ignore', windowsHide: true });
      opener.on('error', () => console.log('Open the displayed address in your browser.'));
    }
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
main().catch(error => { console.error(error.message); stop(1); });
