'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = async function () {
  const base = path.resolve(__dirname, '..', 'test-results');
  const owned = path.join(base, 'verification-key');
  if (path.dirname(owned) !== base) throw new Error('Unexpected verification cleanup target.');
  if (fs.existsSync(path.join(owned, '.ntk-verification-owned'))) fs.rmSync(owned, { recursive: true, force: true });
};
