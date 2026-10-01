const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || '.');
const excluded = new Set(['node_modules', '.git', 'dist', 'data', '.agent-work', '.playwright-mcp', 'test-results', 'playwright-report']);
const hits = [];
let filesScanned = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!excluded.has(entry.name)) walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const file = path.join(dir, entry.name);
      // Never read the encryption master key or browser profile storage.
      if (entry.name === '.encryption-key' || entry.name.startsWith('.env') || /\.(db|sqlite|sqlite3)(?:-(?:wal|shm))?$/i.test(entry.name) || /\.(zip|png|jpg|jpeg|webp|ico|woff2?)$/i.test(entry.name)) continue;
      if (fs.statSync(file).size > 8 * 1024 * 1024) continue;
      const content = fs.readFileSync(file).toString('utf8');
      filesScanned++;
      const matches = content.match(/(?:AIza[A-Za-z0-9_-]{35}|hf_[A-Za-z0-9]{24,}|xai-[A-Za-z0-9_-]{24,}|gsk_[A-Za-z0-9]{24,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|Bearer\s+[A-Za-z0-9_-]{32,}|[A-Fa-f0-9]{32}:[A-Fa-f0-9]{32}:[A-Fa-f0-9]{16,})/g) || [];
      // Existing explicit redaction fixtures are synthetic and scoped to tests.
      const rel = path.relative(root, file);
      const isFixture = /(?:__tests__|tests)[\\/]/.test(rel);
      const unexpected = matches.filter(value => !(
        isFixture && /(?:fake|test|example|1234567890|AAAA|aaaa|BBBB|bbbb)/i.test(value)
        || /error-sanitization\.test\.ts$/.test(rel) && content.includes(value + '.secret.secret')
      ));
      if (unexpected.length) hits.push({ file: rel, count: unexpected.length });
    }
  }
}
walk(root);
console.log(JSON.stringify({ root, filesScanned, result: hits.length ? 'FAIL' : 'CLEAN', hits }));
process.exitCode = hits.length ? 1 : 0;
