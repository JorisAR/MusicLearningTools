// npm run publish: test, build, and push this branch to main. GitHub does the rest
// (.github/workflows/deploy.yml): both sites on Pages, and the APK in the one release.
import { execSync } from 'node:child_process';

const root = new URL('../../', import.meta.url);
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });
const read = (cmd) => execSync(cmd, { cwd: root }).toString().trim();
const stop = (why) => { console.error(`\nNothing was published. ${why}`); process.exit(1); };

if (read('git status --porcelain')) stop('Commit your changes first.');
run('git fetch origin main');
if (read('git rev-list HEAD..origin/main')) stop('main has commits this branch is missing. Merge origin/main first.');
if (!read('git rev-list origin/main..HEAD')) stop('main is already up to date with this branch.');
try {
  run('npm test');
  run('npm test', new URL('../', import.meta.url));
  run('npm run build', new URL('../', import.meta.url));
} catch { stop('A check failed, see above.'); }
run('git push origin HEAD:main');
console.log('\nPushed. The pages and the APK update in about five minutes: https://github.com/JorisAR/MusicLearningTools/actions');
