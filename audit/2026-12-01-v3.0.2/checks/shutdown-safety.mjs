import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {main} from '../../../kill-all-scripts.js';

const root = new URL('../../../', import.meta.url);
const source = execFileSync('git', ['show', '0c26cc9:kill-all-scripts.js'], {cwd: root, encoding: 'utf8'});
const before = Function(source.replace(/^export /gm, '') + ';return main;')();
async function run(shutdown) {
  let remoteAlive = true;
  const calls = [];
  await shutdown({
    getHostname: () => 'home',
    scan: server => server === 'home' ? ['n00dles', 'foodnstuff'] : ['home'],
    ps: server => server === 'n00dles' && remoteAlive ? [{pid: 2, filename: 'worker.js', args: []}] : [],
    killall: server => {calls.push(['kill', server]); if (server === 'home') assert.equal(remoteAlive, false);},
    sleep: async delay => {assert.equal(delay, 20); calls.push(['wait']); remoteAlive = false;},
    ls: (server, suffix) => {assert.equal(suffix, '.js'); return ['worker.js'];},
    rm: (file, server) => {
      assert.equal(remoteAlive, false, 'Remote process must stop before deleting its scripts');
      calls.push(['remove', server, file]); return true;
    },
  });
  return calls;
}
await assert.rejects(run(before), /Remote process must stop/);
const calls = await run(main);
assert(calls.some(([kind]) => kind === 'wait'));
assert(!calls.some(([kind, server]) => kind === 'kill' && server === 'foodnstuff'));
assert.deepEqual(calls.at(-1), ['kill', 'home']);
console.log('Shutdown: historical process-array comparison reproduced; remote cleanup waits for exit, empty hosts skip kill, and home stops last.');
