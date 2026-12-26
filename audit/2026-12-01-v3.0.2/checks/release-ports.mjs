import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {officialPort} from './engine-adapter.mjs';
import {runScriptLocal} from '../../../utils.js';
import {main as stockCheck} from '../../../bin/bn1-stock.js';
import {harness} from '../../2026-10-17-speedrun/checks/stock-market-fixture.mjs';

// Use the released port implementation and forbid deprecated entry points on modern paths.
const Port = officialPort(), root = new URL('../../../', import.meta.url);
let nextPid = 100000;
for (const modern of typeof Port.prototype.isEmpty === 'function' ? [false, true] : [false]) {
  const getHandle = pid => {
    const raw = new Port(pid);
    return new Proxy(raw, {get(target, key) {
      if (modern && ['empty', 'full'].includes(key)) throw Error('Deprecated handle call: ' + key);
      if (!modern && ['isEmpty', 'isFull'].includes(key)) return undefined;
      const value = target[key]; return typeof value === 'function' ? value.bind(target) : value;
    }});
  };
  const ports = modern ? {port: {getHandle}, getPortHandle: () => assert.fail('Used deprecated port API')}
    : {getPortHandle: getHandle};
  for (const [namespace, file, method, value] of [
    ['singularity', 'singRun', 'getCurrentWork', {type: 'FACTION', factionName: 'CyberSec'}],
    ['sleeve', 'sleeveRun', 'getTask', {type: 'RECOVERY'}],
    ['corporation', 'corpRun', 'getDivision', {industry: 'Tobacco', products: ['Prod v1']}],
    ['stock', 'stockRun', 'getPosition', [10, 5, 0, 0]],
    ['bladeburner', 'bbRun', 'getCurrentAction', {type: 'Black Operations', name: 'Operation Daedalus'}],
    ['gang', 'gangRun', 'getGangInformation', {faction: 'Slum Snakes'}],
    ['hacknet', 'hnRun', 'numHashes', 10],
    ['stanek', 'stanekRun', 'activeFragments', []],
  ]) {
    const {main} = await import(new URL('../../../bin/' + file + '.js', import.meta.url));
    for (const fails of [false, true]) {
      const active = new Set();
      const ns = {...ports, print() {}, getScriptRam: () => 64, getFunctionRamCost: () => 1.6,
        isRunning: pid => active.has(pid), exec(script, host, options, ...args) {
          assert.equal(host, 'home'); const pid = nextPid++; active.add(pid);
          queueMicrotask(async () => {
            let exit;
            const api = {[method]: () => {if (fails) throw Error('fixture failure'); return value;}};
            await main({...ports, pid, args, [namespace]: api, atExit: cb => exit = cb,
              getFunctionRamCost: () => 1.6, ramOverride: n => n});
            exit(); active.delete(pid);
          }); return pid;
        }};
      const reply = await runScriptLocal(ns, 'bin/' + file + '.js', false, [method]);
      if (fails) assert.match(reply, /^ERROR:.*fixture failure/s);
      else assert.deepEqual(reply, value);
    }
  }
  // Immediate replies and undefined payloads must not be confused with an empty port.
  for (const value of [undefined, null, false, 0, '', []]) {
    const ns = {...ports, print() {}, getScriptRam: () => 4, isRunning: () => false,
      exec() {const pid = nextPid++; getHandle(pid).write(value); return pid;}};
    assert.deepEqual(await runScriptLocal(ns, 'fast.js'), value);
  }
}

// The historical typo was silently caught as "unknown stocks", preventing a BN1 install.
const oldCode = execFileSync('git', ['show', '0c26cc9:bin/bn1-stock.js'], {cwd: root, encoding: 'utf8'});
const oldCheck = Function(oldCode.replace(/^export /gm, '') + ';return main;')();
const h = harness(); h.populate(); h.Player.hasWseAccount = true;
function snapshot(main = stockCheck) {
  let exit, result;
  main({pid: 1, stock: h.stock, port: {getHandle: () => ({write: value => result = value})},
    getPortHandle: () => ({write: value => result = value}), atExit: fn => exit = fn});
  exit(); return result;
}
assert.equal(snapshot(oldCheck).known, false);
assert.equal(snapshot().shares, 30000);
for (const stock of Object.values(h.market)) stock.playerShares = stock.playerShortShares = 0;
assert.deepEqual(snapshot(), {known: true, shares: 0, value: 0});
h.Player.hasTixApiAccess = false;
assert.equal(snapshot().known, false, 'Never authorize an install with unverified manual holdings');
h.Player.hasWseAccount = false;
assert.deepEqual(snapshot(), {known: true, shares: 0, value: 0});
console.log('Released ports: all eight RPC namespaces, failure replies, immediate values, legacy fallback, and BN1 stock verification passed.');
