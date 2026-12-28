// Local development against a local D1 database.
//   node scripts/local.mjs setup   reset the local database, then load demo data
//   node scripts/local.mjs dev     serve dist/ and the API on http://localhost:8788
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// D1 fails with "internal error" when its file path passes the 260-character limit on Windows.
// It adds about 125 characters below the state folder, so deep checkouts keep their state in the temp folder.
let state = resolve('.wrangler/state');
if (process.platform === 'win32' && state.length > 130) {
  state = join(tmpdir(), 'duoswipe-state');
  console.log(`This folder path is too long for D1 on Windows. Local data is stored in ${state}.`);
}

const wrangler = (args) => {
  try {
    execSync(`npx wrangler ${args} --persist-to "${state}"`, { stdio: 'inherit' });
  } catch (error) {
    process.exit(error.status ?? 1); // Wrangler already printed the reason.
  }
};

if (process.argv[2] === 'setup') {
  if (!existsSync('.dev.vars')) copyFileSync('.dev.vars.example', '.dev.vars');
  try {
    rmSync(state, { recursive: true, force: true });
  } catch {
    console.error('The local database is in use. Stop the dev server, then run setup again.');
    process.exit(1);
  }
  wrangler('d1 migrations apply duoswipe --local');
  wrangler('d1 execute duoswipe --local --file seed/dev.sql');
} else {
  wrangler('pages dev --port 8788');
}
