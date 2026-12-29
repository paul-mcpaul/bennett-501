// npm run release: raises the version by 0.01 past the live one, runs the tests, then pushes to main,
// which publishes the site. If a push fails, running it again doesn't raise the number twice.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { nextVersion } from './next-version.js';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = (why) => { console.error(why); process.exit(1); };

if (git('branch', '--show-current') !== 'main') stop('Switch to main first: only main is published.');
if (git('status', '--porcelain')) stop('Commit your changes first.');
git('fetch', 'origin', 'main');
if (git('rev-list', '--count', 'HEAD..origin/main') !== '0') stop('GitHub has changes this copy does not. Pull them first.');
if (git('rev-list', '--count', 'origin/main..HEAD') === '0') stop('Nothing new to publish.');

execFileSync('npm', ['test'], { stdio: 'inherit' });

const file = new URL('../version.json', import.meta.url);
const here = JSON.parse(readFileSync(file, 'utf8')).version;
const liveHasOne = git('ls-tree', '--name-only', 'origin/main', 'version.json');
const live = liveHasOne ? JSON.parse(git('show', 'origin/main:version.json')).version : null;
const version = nextVersion(here, live);
if (version !== here) {
  writeFileSync(file, `{ "version": "${version}" }\n`);
  git('commit', '-m', `v${version}`, '--', 'version.json');
}
git('push', 'origin', 'main');
console.log(`Pushed v${version}. The site updates in a minute or two.`);
