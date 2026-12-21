// npm run signing-key: once, before the first Android release. Makes the key that signs the APK and
// stores it as encrypted repository secrets. Android only installs an update signed with the same key,
// so keep a copy of the file somewhere safe. The password is never printed.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const dir = process.env.STUDIO_KEY_DIR ?? join(homedir(), '.music-studio');
const key = join(dir, 'studio.keystore');
const pass = join(dir, 'password.txt');
if (existsSync(key)) console.log(`Using the key you already have in ${dir}`);
else {
  mkdirSync(dir, { recursive: true });
  const password = randomBytes(24).toString('hex');
  // keytool comes with Java but often isn't on the PATH.
  const home = /java\.home = (.+)/.exec(spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8' }).stderr)?.[1].trim();
  const keytool = home ? join(home, 'bin', 'keytool') : 'keytool';
  execFileSync(keytool, ['-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-alias', 'studio', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000', '-dname', 'CN=Music Studio', '-storepass:env', 'STUDIO_PASS', '-keypass:env', 'STUDIO_PASS'], { env: { ...process.env, STUDIO_PASS: password }, stdio: ['ignore', 'ignore', 'inherit'] });
  writeFileSync(pass, password, { mode: 0o600 });
  console.log(`Made a key in ${dir}`);
}
if (process.argv.includes('--local')) process.exit(0);
const secret = (name, value) => execFileSync('gh', ['secret', 'set', name], { input: value, stdio: ['pipe', 'inherit', 'inherit'] });
secret('ANDROID_KEY', readFileSync(key).toString('base64'));
secret('ANDROID_KEY_PASSWORD', readFileSync(pass, 'utf8'));
console.log(`Stored in the repository's secrets. Back up ${dir}: without it, future versions can't install over this one.`);
