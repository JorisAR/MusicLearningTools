// Runs every *.test.js here. Node 22 no longer takes a folder for --test, and Windows shells don't expand globs.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const dir = new URL('.', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => new URL(f, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
process.exit(spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1);
