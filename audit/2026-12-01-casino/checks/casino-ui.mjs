// Exercise actual released casino/SidebarItem components; no live save or money edits.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {engine, requireDependency} from '../../2026-12-01-v3.0.2/checks/engine-adapter.mjs';

process.env.NODE_ENV = 'production';
const {JSDOM} = requireDependency('jsdom'), ts = requireDependency('typescript');
const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {pretendToBeVisual: true});
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'XPathResult'])
  Object.defineProperty(globalThis, key, {value: dom.window[key], configurable: true});
const React = requireDependency('react'), ReactDOM = requireDependency('react-dom');
const {Button} = requireDependency('@mui/material'), h = React.createElement;
const root = document.getElementById('root'), modules = new Map();
let state;
const Player = {
  canAfford: bet => bet <= state.money,
  getCasinoWinnings: () => state.earned,
  gainMoney(amount) {
    state.money += amount; state.earned += amount;
    if (amount) {
      state.paid++;
      if (document.querySelector('input[type="number"]')) state.visiblePaid++;
      assert(amount > 0, 'Recorded sequence must win every paid bet');
    } else state.samples++;
  },
};
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const exports = {}; modules.set(file, exports);
  const code = ts.transpileModule(readFileSync(resolve(engine, 'src', file), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true},
  }).outputText;
  Function('require', 'exports', 'setTimeout', code)(specifier => {
    if (specifier === 'react' || specifier.startsWith('@mui/')) return requireDependency(specifier);
    if (specifier === '@player') return {Player};
    if (specifier.endsWith('/DialogBox')) return {dialogBoxCreate: msg => {state.dialogs.push(msg);}};
    if (specifier.endsWith('/Settings')) return {Settings: {theme: {disabled: '#888'}}};
    if (specifier.endsWith('/formatNumber')) return {formatMoney: String};
    if (specifier === './Game') return load('Casino/Game.ts');
    if (specifier === './RNG') return load('Casino/RNG.ts');
    if (specifier === './utils') return load('Casino/utils.ts');
    if (specifier === './BetInput') return load('Casino/BetInput.tsx');
    throw Error('Unmodeled casino dependency: ' + specifier);
  }, exports, (_callback, delay) => {
    assert.equal(delay, 250); state.unlockTimers++;
    // Timers only unlock the disabled UI buttons. The original trusted callback still runs.
  });
  return exports;
}
const {CoinFlip} = load('Casino/CoinFlip.tsx'), {SidebarItem} = load('Sidebar/ui/SidebarItem.tsx');
const {BadRNG} = load('Casino/RNG.ts');
const repo = new URL('../../../', import.meta.url);
const bare = code => code.replace(/^import[\s\S]*?from ['"][^'"]+['"];?\s*/gm, '').replace(/^export /gm, '');
const old = execFileSync('git', ['show', 'fe7e5b3:coinflip.js'], {cwd: repo, encoding: 'utf8'});
const current = readFileSync(new URL('coinflip.js', repo), 'utf8');
async function run(code, {money = 1e6, delayedNavigation = 0, missingTerminal = false, blockedNavigation = false,
  collapsed = false, seed = 302, injectCash = false} = {}) {
  state = {money, earned: 10e9 - 200000, samples: 0, paid: 0, visiblePaid: 0, unlockTimers: 0, dialogs: [], logs: [], sleeps: 0};
  BadRNG.x = seed;
  let pendingNavigation;
  function App() {
    const [page, setPage] = React.useState('Terminal');
    const [hackingOpen, setHackingOpen] = React.useState(!collapsed);
    function navigate(key) {
      if (key !== 'Terminal') {setPage(key); return;}
      if (blockedNavigation) return;
      const go = () => {
        const controls = [...document.querySelectorAll('button')];
        setPage(key);
        // Confirm that background collection does not depend on retained DOM properties.
        for (const control of controls) if (!control.isConnected)
          for (const key of Object.keys(control)) if (key.startsWith('__reactProps$')) delete control[key];
      };
      if (delayedNavigation) pendingNavigation = {ticks: delayedNavigation, go};
      else go();
    }
    return h('div', null,
      h(Button, {onClick: () => setHackingOpen(!hackingOpen)}, 'Hacking'),
      h('ul', null, ...['Terminal', 'City'].filter(key => key !== 'Terminal' || (hackingOpen && !missingTerminal))
        .map(key => h(SidebarItem, {key, key_: key, icon: () => null,
        clickFn: () => navigate(key), flash: false, classes: {listitem: 'nav-item', active: 'nav-active'}, sidebarOpen: true}))),
      h('main', null, page === 'City' ? h(Button, {onClick: () => setPage('Casino')}, 'Iker Molina Casino') :
        page === 'Casino' ? h(Button, {onClick: () => setPage('CoinFlip')}, 'Play coin flip') :
        page === 'CoinFlip' ? h(CoinFlip) : h('input', {id: 'terminal-input'})));
  }
  ReactDOM.render(h(App), root);
  const main = Function('getPlayerInfo', 'log', 'formatMoney', bare(code) + ';return main;')(
    async () => ({city: 'Aevum', money: state.money}), (_ns, msg) => state.logs.push(msg), String);
  const ns = {pid: 1, disableLog() {}, atExit() {}, clearPort() {}, writePort() {},
    getMoneySources: () => ({sinceInstall: {casino: state.earned}}),
    printf: msg => state.logs.push(msg), tprint: msg => state.logs.push(msg),
    sleep: async delay => {
      if (++state.sleeps > 1300) throw Error('Casino did not finish');
      if (injectCash && delay === 1000 && state.money === 0) state.money = 1;
      if (pendingNavigation && --pendingNavigation.ticks === 0) {pendingNavigation.go(); pendingNavigation = null;}
    },
    ui: {getGameInfo: () => ({versionNumber: 52}), openTail() {}, closeTail() {}}};
  try {await main(ns);} catch (error) {state.error = String(error);}
  finally {ReactDOM.unmountComponentAtNode(root);}
  assert.equal(state.samples, 1024);
  assert.deepEqual(state.dialogs, []);
  if (missingTerminal || blockedNavigation) {
    assert.match(state.error ?? '', missingTerminal ? /Terminal is available/ : /Casino page did not close/);
    assert.equal(state.paid, 0, 'Do not start the slow visible payout loop on a failed handoff');
    return;
  }
  assert(!state.error, state.error);
  assert(state.earned >= 10e9 && state.earned < 10e9 + 10000, state.logs.join('\n'));
  return {samples: state.samples, paid: state.paid, visiblePaid: state.visiblePaid};
}
const before = await run(old);
assert.equal(before.visiblePaid, 20, 'Reproduce paid bets rendering on the casino screen');
const after = await run(current);
assert.equal(after.visiblePaid, 0, 'All paid bets must work after the casino unmounts');
assert.equal(after.paid, 20);
const poorBefore = await run(old, {money: 1000});
assert.equal(poorBefore.paid, 200, 'Reproduce a permanently small wager');
const poorAfter = await run(current, {money: 1000, seed: 731});
assert.equal(poorAfter.visiblePaid, 4, 'Four winning flips build $1k into enough for the max wager');
assert.equal(poorAfter.paid, 23);
const penniless = await run(current, {money: 0, injectCash: true});
assert.equal(penniless.visiblePaid, 14, 'Wait for seed cash, then raise the wager without a zero-bet spin');
await run(current, {missingTerminal: true});
await run(current, {blockedNavigation: true});
assert.equal((await run(current, {delayedNavigation: 3, collapsed: true})).visiblePaid, 0);
console.log(JSON.stringify({before, after, poorBefore, poorAfter, penniless,
  checks: ['missing/blocked navigation', 'delayed unmount', 'collapsed sidebar', 'deleted DOM handlers', 'zero cash']}));
dom.window.close(); process.exit(0);
