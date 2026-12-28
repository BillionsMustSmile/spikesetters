// Serves dist/ and the API on port 8799 with a new local D1 database for each run.
import { execSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = mkdtempSync(join(tmpdir(), 'duoswipe-'));
const d1 = (args) => execSync(`npx wrangler d1 ${args} --local --persist-to "${state}"`, { stdio: 'ignore' });
d1('migrations apply duoswipe');
d1('execute duoswipe --file seed/dev.sql');
spawn(`npx wrangler pages dev --port 8799 --persist-to "${state}" --binding BATTLE_PASS_MODE=stub --binding EMAIL_MODE=stub`, { shell: true, stdio: 'inherit' });
