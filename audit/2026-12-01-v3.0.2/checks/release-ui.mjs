import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {engine, official, requireDependency} from './engine-adapter.mjs';
import {infiltrationView, finishInfiltrationStage} from '../../../infiltration-ui.js';
const {JSDOM} = requireDependency('jsdom'), ts = requireDependency('typescript');
const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {pretendToBeVisual: true});
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node'])
  Object.defineProperty(globalThis, key, {value: dom.window[key], configurable: true});
const React = requireDependency('react'), ReactDOM = requireDependency('react-dom'), mui = requireDependency('@mui/material');
const h = React.createElement, root = document.getElementById('root');
const compile = code => ts.transpileModule(code, {compilerOptions: {module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React, esModuleInterop: true}}).outputText;

// Render the release's actual overview row. Also cover the div hooks described in the changelog.
const overview = official('ui/React/CharacterOverview.tsx');
const start = overview.lastIndexOf('<TableRow>', overview.indexOf('id="overview-extra-hook-0"'));
const jsx = overview.slice(start, overview.indexOf('</TableRow>', start) + '</TableRow>'.length);
assert(jsx.includes('overview-extra-hook-2'));
const stockSource = readFileSync(new URL('../../../stockmaster.js', import.meta.url), 'utf8');
const initializeHud = Function(stockSource.slice(stockSource.indexOf('function initializeHud()')) + ';return initializeHud;')();
for (const asDiv of [false, true]) for (const nested of [false, true]) {
  const component = asDiv ? jsx.replaceAll('<Typography id=', '<Typography component="div" id=') : jsx;
  const Row = Function('React', 'TableRow', 'TableCell', 'Typography', 'theme', 'classes',
    compile('function Row(){return (' + component + ')}') + ';return Row;')(
    React, mui.TableRow, mui.TableCell, mui.Typography, {colors: {hack: '#0f0'}}, {cell: 'cell'});
  ReactDOM.render(h(mui.Table, null, h(mui.TableBody, null,
    h(mui.TableRow, {id: 'money-row'}, h(mui.TableCell, null, h('p', {id: 'overview-money-hook'}, '$1b'))), h(Row))), root);
  if (nested) for (const i of [0, 1]) {
    const child = document.createElement('p'); child.textContent = 'Original stats row';
    child.id = 'stats-row-' + i; document.getElementById('overview-extra-hook-' + i).append(child);
  }
  const display = initializeHud(); assert(display); display.textContent = '$5b';
  assert.equal(initializeHud(), display, 'Reuse the existing stock row');
  assert.equal(document.getElementById('money-row').nextElementSibling, display.closest('tr'));
  assert.equal(document.getElementById('stock-display-0').textContent, 'Stock');
  const ids = [...document.querySelectorAll('[id]')].map(n => n.id);
  assert.equal(ids.length, new Set(ids).size, 'No cloned stats or overview IDs');
  if (nested) assert.equal(document.getElementById('stats-row-0').textContent, 'Original stats row');
  display.closest('tr').remove();
  assert(document.getElementById('overview-extra-hook-0'), 'Cleanup preserves the game row');
  ReactDOM.unmountComponentAtNode(root);
}
assert.equal(initializeHud(), null, 'A hidden overview must not crash stockmaster');

// The wire colors, question renderer and TSX path changed. Use the actual released model and UI.
const load = file => {
  const path = resolve(engine, 'src', file), exports = {};
  Function('require', 'exports', compile(readFileSync(path, 'utf8')))(name => {
    if (name === 'react' || name === '@mui/material') return requireDependency(name);
    if (name === '@enums') return {AugmentationName: {KnowledgeOfApollo: 'SoA - Knowledge of Apollo'}};
    if (name === '@player') return {Player: {hasAugmentation: () => false}};
    if (name.endsWith('/Settings')) return {Settings: {theme: {primary: '#0f0'}}};
    if (name === './Difficulty') return {interpolate: settings => settings.Trivial};
    if (name.endsWith('/types')) return {isPositiveInteger: n => Number.isInteger(n) && n > 0};
    if (name.endsWith('/randomInRange')) return {randomInRange: min => min};
    throw Error('Unexpected wire dependency: ' + name);
  }, exports); return exports;
};
const modelPath = 'Infiltration/model/WireCuttingModel.' +
  (existsSync(resolve(engine, 'src/Infiltration/model/WireCuttingModel.tsx')) ? 'tsx' : 'ts');
const {WireCuttingModel} = load(modelPath), {WireCuttingGame} = load('Infiltration/ui/WireCuttingGame.tsx');
let completed = 0;
const state = {location: {name: 'NetLink Technologies'}, level: 1, maxLevel: 5, cancel() {}, difficulty: () => 0, setStageTime() {}, onSuccess() {assert.equal(this, state); completed++;},
  onFailure: () => assert.fail('Wire stage failed'), updateEvent: {emit() {}}};
const stage = state.stage = new WireCuttingModel(state);
ReactDOM.render(h(WireCuttingGame, {stage, state}), root);
const view = infiltrationView(document, 'NetLink Technologies'), handled = new WeakSet();
assert.equal(view?.stage, stage); assert.equal(view?.model, state);
assert(finishInfiltrationStage(view, handled)); assert(!finishInfiltrationStage(view, handled));
assert.equal(completed, 1, 'The updated wire display still advances exactly once');
ReactDOM.unmountComponentAtNode(root); dom.window.close();
console.log('Released UI: overview row, p/div hooks, nested stats, safe cleanup, and actual wire model/React stage passed.');

process.exit(0); // React/MUI keeps scheduling animation callbacks after JSDOM teardown.
