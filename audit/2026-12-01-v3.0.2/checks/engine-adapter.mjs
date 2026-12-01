// Test-only adapters for upstream internal refactors; no game arithmetic is replaced.
import {createRequire, stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

export const engine = resolve(process.argv[2] ?? '../bitburner-engine');
export const requireDependency = createRequire(process.env.AUDIT_REQUIRE_FROM ?? resolve(engine, 'package.json'));
export const official = file => readFileSync(resolve(engine, 'src', file), 'utf8');
const bare = text => text.replace(/^import[\s\S]*?from ["'][^"']+["'];?\s*/gm, '').replace(/^export /gm, '');

// Save serialization is outside these in-memory simulations.
export const serialization = {makeSerializable: () => []};
const helpers = official('Corporation/helpers.ts');
const parserStart = helpers.indexOf('const corpFormulaParser =');
export const formulaBindings = parserStart < 0 ? {} : {
  evaluateCorpFormula: Function('Parser', bare(stripTypeScriptTypes(helpers.slice(parserStart,
    helpers.indexOf('export function convertCreatingCorporationCheckResultToMessage', parserStart)))) +
    ';return evaluateCorpFormula;')(requireDependency('expr-eval-fork').Parser),
};

// 3.0.2 flattened the *internal* API factories; the public ns signatures are unchanged.
export function callInternal(fn, context, args = []) {
  const result = fn(context, ...args);
  return typeof result === 'function' ? result(...args) : result;
}

export function officialPort() {
  const source = official('NetscriptPort.ts');
  const preamble = source.includes('export const NetscriptPorts =') ? '' : 'const NetscriptPorts = new Map();';
  return Function('Settings', 'deprecationWarning', preamble + bare(stripTypeScriptTypes(source)) + ';return PortHandle;')(
    {MaxPortCapacity: 50}, () => {});
}
