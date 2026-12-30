// One command that says whether a change may be pushed. Runs the parts at the same time and prints only what matters.
// Needs no model and costs nothing. Usage: npm run check   (CADDY=<path to caddy> also checks the HTTPS proxy)
import {execFileSync, spawn} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url)), read = file => readFileSync(root + file, 'utf8');

function run(name, command, args) {
  return new Promise(resolve => {
    const child = spawn(command, args, {cwd: root, stdio: ['ignore', 'pipe', 'pipe']});
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
    child.on('error', error => resolve({name, ok: false, output: error.message}));
    child.on('close', code => resolve({name, ok: code === 0, output}));
  });
}

/** Pictures made by a browser check were once committed by mistake. Only these belong here. */
function pictures() {
  const extra = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {cwd: root, encoding: 'utf8'}).split('\0')
    .filter(file => /\.(?:png|jpe?g|webp|gif)$/i.test(file) && !/^(?:test\/fixtures|server\/web)\//.test(file) && existsSync(root + file));
  return {name: 'no stray pictures', ok: !extra.length, output: `Remove: ${extra.join(', ')}`};
}

/** The documents people read to continue the work must name the version they describe. */
function versions() {
  const {version} = JSON.parse(read('package.json'));
  const wrong = Object.entries({
    'package-lock.json': JSON.parse(read('package-lock.json')).version === version,
    'PROJECT_STATE.json': JSON.parse(read('PROJECT_STATE.json')).version === version,
    'CHANGELOG.md': read('CHANGELOG.md').match(/^## (\S+)/m)?.[1] === version,
    'STATE.md': read('STATE.md').split('\n')[0].includes(`(${version})`),
    'TEST_REPORT.md': read('TEST_REPORT.md').split('\n')[0].includes(`(${version})`),
  }).filter(([, ok]) => !ok).map(([file]) => file);
  return {name: `documents name version ${version}`, ok: !wrong.length, output: `Not up to date: ${wrong.join(', ')}`};
}

const node = (...args) => [process.execPath, ['--disable-warning=ExperimentalWarning', ...args]];
const results = await Promise.all([
  versions(),
  pictures(),
  run('automated tests', 'npm', ['test']),
  run('browser: answers, editing, search, recovery', ...node('server/e2e/answers.mjs')),
  run('browser: paid flow with stand-ins', ...node('server/e2e/paid.mjs')),
  run('browser: terms, letters, new password', ...node('server/e2e/service.mjs')),
  ...process.env.CADDY ? [run('browser: HTTPS proxy', ...node('server/e2e/proxy.mjs', process.env.CADDY))] : [],
]);
for (const {name, ok, output} of results) {
  const passed = /^# pass (\d+)/m.exec(output)?.[1] ?? output.match(/^ok - /gm)?.length;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok && passed ? ` (${passed})` : ''}`);
  if (!ok) console.log(output.split('\n').filter(line => !/^\s*(?:# Subtest|ok \d|---|\.\.\.|duration_ms|type:)/.test(line)).slice(-40).join('\n'));
}
if (!process.env.CADDY) console.log('SKIP  browser: HTTPS proxy (set CADDY)');
process.exitCode = results.every(r => r.ok) ? 0 : 1;
