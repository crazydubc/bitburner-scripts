// Protect a final BlackOp across manager restarts without freezing normal action selection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root = new URL('../../../', import.meta.url);
const old = execFileSync('git', ['show', '0c26cc9:bladeburner.js'], {cwd: root, encoding: 'utf8'});
const current = readFileSync(new URL('bladeburner.js', root), 'utf8');
const bare = code => code.replace(/^import[\s\S]*?from ['"][^'"]+['"];?\s*/gm, '').replace(/^export /gm, '');
const final = 'Operation Daedalus';
async function run(code, action, remaining = [final]) {
  const calls = [], logs = [];
  const rpc = async (ns, fn, ...args) => {
    calls.push([fn, ...args]);
    switch (fn) {
      case 'getRank': return 1e6;
      case 'getCurrentAction': return action;
      case 'getActionCountRemaining': return 1;
      case 'getCityEstimatedPopulation': return args[0] === 'Sector-12' ? 1e9 : 2e9;
      case 'getCityCommunities': return 1;
      case 'getCityChaos': return 0;
      case 'getCity': return 'Sector-12';
      case 'getActionEstimatedSuccessChance': return [1, 1];
      case 'getStamina': return [1, 100];
      case 'getActionTime': return 1000;
      case 'getActionRepGain': return 1;
      case 'switchCity': case 'startAction': return true;
      default: assert.fail(fn);
    }
  };
  const bindings = {bbRun: rpc, formatDuration: String, formatNumberShort: String, log: (_, msg) => logs.push(msg)};
  const api = Function(...Object.keys(bindings), bare(code) + `
    options=Object.fromEntries(argsSchema); inFaction=true; lastAssignedTask=null; currentTaskEndTime=0;
    remainingBlackOpsNames=${JSON.stringify(remaining)}; contractNames=[]; operationNames=[];
    generalActionNames=['Training','Field Analysis','Diplomacy'];
    blackOpsRanks={'Operation Daedalus':400000}; maxRankNeeded=400000; resetInfo={lastNodeReset:Date.now()};
    spendSkillPoints=async()=>{}; canDoBladeburnerWork=async()=>true;
    return {loop:mainLoop, assigned:()=>lastAssignedTask};
  `)(...Object.values(bindings));
  await api.loop({alert: msg => logs.push(msg)});
  return {calls, logs, assigned: api.assigned()};
}
const active = {type: 'Black Operations', name: final};
const before = await run(old, active);
assert(before.calls.some(([fn]) => fn === 'switchCity'));
assert(before.calls.some(([fn]) => fn === 'startAction'), 'Reproduce interrupted final operation');
const after = await run(current, active);
assert.equal(after.assigned, final);
assert(!after.calls.some(([fn]) => fn === 'switchCity' || fn === 'startAction'));
for (const [action, remaining] of [[{type: 'General', name: 'Training'}, [final]], [null, []]]) {
  const normal = await run(current, action, remaining);
  assert(normal.calls.some(([fn, type, name]) => fn === 'startAction' && type === 'General' && name === 'Field Analysis'));
}
console.log('Bladeburner: historical final-operation interruption reproduced; final BlackOp preserved before relocation/recovery; normal and post-completion work resumes.');
