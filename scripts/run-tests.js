'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

// CI must never inherit production credentials or feature flags.
const allowed = /^(PATH|HOME|USERPROFILE|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|LANG|LC_.*|TZ)$/i;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)));
Object.assign(env, {
  NODE_ENV: 'test',
  SESSION_SECRET: 'calendaria-test-only-secret-not-for-production',
  DOTENV_CONFIG_PATH: path.resolve('test/.env.disabled'),
  DOTENV_CONFIG_QUIET: 'true',
});
const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], {
  env,
  stdio: 'inherit',
});
if (result.error) console.error(result.error);
process.exitCode = result.status ?? 1;
