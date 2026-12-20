// Real engine grid dimensions, fragment shapes, placement and collision checks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
import {official, serialization} from '../../2026-12-01-v3.0.2/checks/engine-adapter.mjs';

const root = new URL('../../../', import.meta.url);
const current = readFileSync(new URL('stanek.js', root), 'utf8');
const baseline = execFileSync('git', ['show', 'ea7d164:stanek.js'], {cwd: root, encoding: 'utf8'});
const bare = s => s.replace(/^import[\s\S]*?from ['"][^'"]+['"];?\s*/gm, '').replace(/^export /gm, '');
function build(file, bindings, result) {
  const deps = {...serialization, constructorsForReviver: {}, getKeyList: () => [], ...bindings};
  return Function(...Object.keys(deps), bare(stripTypeScriptTypes(official(file), {mode: 'transform'})) +
    ';return ' + result)(...Object.values(deps));
}
const {FragmentTypeEnum, Effect} = build('CotMG/FragmentType.ts', {}, '({FragmentTypeEnum, Effect})');
const Shapes = build('CotMG/data/Shapes.ts', {}, 'Shapes');
const helperSource = official('CotMG/Helper.tsx');
const rotationStart = helperSource.indexOf('export const normalizeFragmentRotation =');
// 3.0.1 performs placement without this helper; 3.0.2 introduced it internally.
const normalizeFragmentRotation = rotationStart < 0 ? undefined :
  Function(bare(stripTypeScriptTypes(helperSource.slice(rotationStart,
    helperSource.indexOf('\n};', rotationStart) + 3))) + ';return normalizeFragmentRotation;')();
assert(rotationStart >= 0 || !official('CotMG/Fragment.ts').includes('normalizeFragmentRotation'));
const {FragmentById, Fragments} = build('CotMG/Fragment.ts',
  {FragmentTypeEnum, Effect, Shapes, normalizeFragmentRotation}, '({FragmentById, Fragments})');
const ActiveFragment = build('CotMG/ActiveFragment.ts', {FragmentById}, 'ActiveFragment');
const BaseGift = build('CotMG/BaseGift.ts', {ActiveFragment}, 'BaseGift');
const StanekConstants = build('CotMG/data/Constants.ts', {}, 'StanekConstants');
const Player = {activeSourceFileLvl: () => 0};
const currentNodeMults = {StaneksGiftExtraSize: -99};
const StaneksGift = build('CotMG/StaneksGift.ts',
  {BaseGift, ActiveFragment, FragmentById, FragmentTypeEnum, StanekConstants, Player, currentNodeMults}, 'StaneksGift');

function runner(source) {
  return Function('getConfiguration', 'stanekRun', 'bbRun', 'getReset', 'log', bare(source) + ';return main;')(
    ns => ({clear: false, 'force-width': null, 'force-height': null, ...ns.options}),
    async (ns, method, ...args) => {
      ns.calls.push([method, ...args]);
      if (method === 'activeFragments') return ns.gift.fragments.map(f => f.copy());
      if (method === 'placeFragment') {
        const [x, y, rotation, id] = args;
        const result = ns.gift.place(x, y, rotation, FragmentById(id));
        assert(result, `Engine rejected ${JSON.stringify(args)} on ${ns.gift.width()}x${ns.gift.height()}`);
        return result;
      }
      assert.fail(method);
    }, async ns => ns.inBB, async () => ({currentNode: 13}), (ns, text) => ns.logs.push(text));
}
function fixture(base = -90, options = {}, inBB = false) {
  const gift = new StaneksGift();
  gift.baseSize = () => base;
  const ns = {gift, options, inBB, calls: [], logs: [], clears: 0,
    stanek: {giftWidth: () => gift.width(), giftHeight: () => gift.height(),
      clearGift: () => {ns.clears++; gift.clear();}}};
  return ns;
}

// Reproduce the reported failure on the actual minimum dimensions, not a made-up 0x0 board.
const minimum = new StaneksGift();
assert.deepEqual([minimum.width(), minimum.height()], [2, 3]);
await assert.rejects(runner(baseline)(fixture()), /Cannot read properties of undefined.*height/);

const main = runner(current), dimensions = new Set();
for (let base = -90; base <= 60; base++) {
  const ns = fixture(base), key = `${ns.gift.width()}x${ns.gift.height()}`;
  if (dimensions.has(key)) continue;
  dimensions.add(key);
  await main(ns);
  assert(ns.gift.fragments.length > 0, `${key} must receive a supported layout`);
  assert(ns.logs.some(s => s.startsWith('SUCCESS:')));
  const saved = ns.gift.fragments.map(f => ({...f, numCharge: 50, highestCharge: 100}));
  ns.gift.fragments.forEach(f => {f.numCharge = 50; f.highestCharge = 100;});
  await main(ns);
  assert.deepEqual(ns.gift.fragments.map(f => ({...f})), saved, 'A restart must preserve existing charges');
  assert.equal(ns.clears, 0);
}

// Bladeburner substitutions must not mutate the shared layout for the next invocation.
const bb = fixture(-90, {}, true);
await main(bb);
assert.deepEqual(bb.gift.fragments.map(f => f.id), [30]);
const hacking = fixture(-90);
await main(hacking);
assert.deepEqual(hacking.gift.fragments.map(f => f.id), [0]);

// A forced sub-grid must fit the real gift; unsupported limits must not erase a charged board.
const capped = fixture(-90, {'force-width': 99, 'force-height': 99});
await main(capped);
assert.deepEqual(capped.gift.fragments.map(f => f.id), [0]);
for (const options of [
  {'force-width': 1}, {'force-height': 1}, {'force-width': -2}, {'force-height': 2.5},
  {'force-width': 'not-a-number'}, {'force-height': Infinity},
]) {
  const ns = fixture(9, options, true);
  assert(ns.gift.place(0, 0, 0, FragmentById(0)));
  ns.gift.fragments[0].numCharge = 777;
  await main(ns);
  assert.equal(ns.clears, 0);
  assert.equal(ns.gift.fragments[0].numCharge, 777);
  assert(ns.logs.some(s => /WARNING|ERROR/.test(s)), 'Explain an unsupported grid without throwing');
}
assert(Fragments.length > 0);
console.log(`Stanek: baseline height crash reproduced; ${dimensions.size} engine grid sizes, charged restarts, Bladeburner and forced bounds passed.`);
