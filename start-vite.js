// Legacy frontend entrypoint uses the same portable loopback launcher.
process.argv[2] = 'frontend';
require('./scripts/launch-local.cjs');
