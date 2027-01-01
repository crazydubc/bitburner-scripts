// Execute the real replacement/review path and RPC helper against official product APIs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
import {main as helper} from '../../../bin/corpRun.js';
import {official, serialization, callInternal} from '../../2026-12-01-v3.0.2/checks/engine-adapter.mjs';

const root = new URL('../../../', import.meta.url);
const current = readFileSync(new URL('corporation.js', root), 'utf8');
const baseline = execFileSync('git', ['show', 'ea7d164:corporation.js'], {cwd: root, encoding: 'utf8'});
const bare = s => s.replace(/^import[\s\S]*?from ['"][^'"]+['"];?\s*/gm, '').replace(/^export /gm, '');
function build(source, bindings, result) {
  const deps = {...serialization, constructorsForReviver: {}, ...bindings};
  return Function(...Object.keys(deps), bare(stripTypeScriptTypes(source, {mode: 'transform'})) +
    ';return ' + result)(...Object.values(deps));
}
const CityName = {Sector12: 'Sector-12', Aevum: 'Aevum', Volhaven: 'Volhaven',
  Chongqing: 'Chongqing', NewTokyo: 'New Tokyo', Ishima: 'Ishima'};
const cities = Object.values(CityName), div = 'Tobacco';
const {CorpEmployeeJob} = build(official('Corporation/Enums.ts'), {}, '({CorpEmployeeJob})');
const Product = build(official('Corporation/Product.ts'), {CityName, CorpEmployeeJob,
  createEnumKeyedRecord: (keys, value) => Object.fromEntries(Object.values(keys).map(k => [k, value(k)]))}, 'Product');
const actions = official('Corporation/Actions.ts'), start = actions.indexOf('export function makeProduct(');
assert(start >= 0);
const makeProduct = build(actions.slice(start, actions.indexOf('\nexport function ', start + 1)), {Product}, 'makeProduct');
const CorpUnlockName = {WarehouseAPI: 'Warehouse API', MarketResearchDemand: 'Market Research - Demand',
  MarketDataCompetition: 'Market Data - Competition'};

function fixture(source, retired = 'Prod v3') {
  const d = {name: div, industry: div, makesProducts: true, maxProducts: 3,
    offices: Object.fromEntries(cities.map(c => [c, {}])), products: new Map(),
    researchPoints: 1000, lastCycleRevenue: 2e8, lastCycleExpenses: 1e7,
    thisCycleExpenses: 0, thisCycleRevenue: 0,
    discontinueProduct(name) {this.products.delete(name);}};
  for (const name of ['Prod v1', 'Prod v2', 'Prod v3']) {
    const product = new Product({name, createCity: cities[0], designInvestment: 1e9, advertisingInvestment: 1e9});
    product.developmentProgress = 100;
    product.stats.quality = name === retired ? 1 : 100;
    for (const data of Object.values(product.cityData)) {data.actualSellAmount = 10; data.stored = 100;}
    d.products.set(name, product);
  }
  const corp = {public: false, funds: 1e15, revenue: 2e8, expenses: 1e7, valuation: 1e12,
    divisions: new Map([[div, d]]), unlocks: new Set(Object.values(CorpUnlockName)),
    state: {nextName: 'EXPORT', prevName: 'PRODUCTION'}, getCycleDividends: () => 0,
    loseFunds(amount) {this.funds -= amount;}};
  corp.divisions.set('Agriculture', {...d, name: 'Agriculture', industry: 'Agriculture', makesProducts: false,
    offices: {[cities[0]]: {}}, products: new Map()});
  const api = build(official('NetscriptFunctions/Corporation.ts'), {
    Player: {corporation: corp}, CorpUnlockName, makeProduct,
    helpers: {string: (_, name, value) => {assert.equal(typeof value, 'string', name); return value;},
      number: (_, name, value) => {assert.equal(typeof value, 'number', name); return value;},
      log: () => {}, errorMessage: (_, message) => message},
    getEnumHelper: () => ({nsGetMember: (_, value) => {assert(cities.includes(value)); return value;}}),
    getRecordKeys: Object.keys, setDeprecatedProperties: () => {}, setRemovedFunctions: () => {},
    corpConstants: {secondsPerMarketCycle: 10},
  }, 'NetscriptCorporation()');
  const reads = [], calls = [], errors = [];
  let failRead = false;
  const publicAPI = Object.fromEntries(['getDivision', 'getProduct', 'getCorporation', 'makeProduct', 'discontinueProduct']
    .map(fn => [fn, (...args) => {
      calls.push([fn, ...args]);
      if (fn === 'getProduct') {
        if (failRead) throw Error('Warehouse API access denied');
        reads.push(args);
      }
      return callInternal(api[fn], {}, args);
    }]));
  const rpc = async (_, fn, ...args) => {
    let finish, reply;
    await helper({args: [fn, ...args], pid: 1, ramOverride: n => n,
      getFunctionRamCost: name => name === 'baseCost' ? 1.6 : 20,
      getPortHandle: () => ({write: v => {reply = structuredClone(v);}}),
      atExit: callback => {finish = callback;}, corporation: publicAPI});
    finish();
    if (typeof reply === 'string' && reply.startsWith('ERROR:')) {errors.push(reply); throw Error(reply);}
    return reply;
  };
  const manager = Function('corpRun', 'log', 'recordRunEvents', bare(source) + `
    bn3Reset = true; bnMults = {CorporationValuation: 1}; investOffer = {round: 2, funds: 1e12};
    fundingGrowthCycles = 0;
    hasDivDB.Agriculture = {name: 'Agriculture', industry: 'Agriculture', makesProducts: false,
      cities: ['Sector-12'], products: []};
    supplyPlan = {phase: 2, ready: true, goods: {Tobacco: []}};
    staffSupplyRound = async () => {}; teaParty = async () => false; updateHud = async () => {};
    return {runSupplyPhase, roundTwoSelling,
      cache(d) {hasDivDB.Tobacco = d;}, cached: () => hasDivDB.Tobacco,
      reviewing: () => investmentReview,
      clearReview() {investmentReview = null;},
    };
  `)(rpc, () => {}, () => {});
  return {corp, d, reads, calls, errors, manager, rpc, setFailRead: () => {failRead = true;}};
}

for (const retired of ['Prod v2', 'Prod v3']) {
  for (const [label, source] of [['baseline', baseline], ['fixed', current]]) {
    const h = fixture(source, retired), ns = {};
    h.manager.cache(await h.rpc(ns, 'getDivision', div));
    const funds = h.corp.funds;
    // The actual EXPORT manager retires the weakest product and starts v4.
    assert.equal(await h.manager.runSupplyPhase(ns), 2);
    assert(!h.d.products.has(retired));
    assert(h.d.products.has('Prod v4'));
    assert(h.d.products.has('Prod v1'), 'Keep the remaining sellers');
    assert.equal(funds - h.corp.funds, 16e9, 'The existing design budget is unchanged');
    assert(h.manager.cached().products.includes(retired), 'Exercise the real stale cycle snapshot');
    h.corp.state.nextName = 'START';
    h.reads.length = 0;
    if (label === 'baseline') {
      await assert.rejects(h.manager.runSupplyPhase(ns), new RegExp(`Invalid product name: '${retired}'`));
      assert.equal(h.errors.length, 1);
    } else {
      assert.equal(await h.manager.runSupplyPhase(ns), 2);
      assert(h.manager.reviewing(), 'Continue the investment review after retirement');
      assert(!h.reads.some(([, , name]) => name === retired));
      assert(h.reads.some(([, , name]) => name === 'Prod v4'));
      assert.equal(h.reads.length, 3 * cities.length);
      assert.deepEqual(h.manager.cached().products, [...h.d.products.keys()]);
      assert.equal(h.errors.length, 0);
      assert.equal(h.corp.funds, funds - 16e9, 'Reading the live lineup never spends more cash');
    }
  }
}

// Live sales and profit must drive readiness; a cached seller can stop selling or disappear.
for (const mode of ['empty', 'developing', 'no-sales', 'loss', 'access-error']) {
  const h = fixture(current);
  h.manager.cache(await h.rpc({}, 'getDivision', div));
  if (mode === 'empty') h.d.products.clear();
  if (mode === 'developing') for (const p of h.d.products.values()) p.developmentProgress = 50;
  if (mode === 'no-sales') for (const p of h.d.products.values())
    for (const data of Object.values(p.cityData)) data.actualSellAmount = 0;
  if (mode === 'loss') h.d.lastCycleExpenses = h.d.lastCycleRevenue + 1;
  if (mode === 'access-error') {
    h.setFailRead();
    await assert.rejects(h.manager.roundTwoSelling({}), /Warehouse API access denied/);
  } else assert.equal(await h.manager.roundTwoSelling({}), false);
  if (mode === 'empty') assert.equal(h.reads.length, 0);
}
console.log('Both Prod v2 and Prod v3 crashes reproduced; EXPORT replacement → START review, six cities, readiness and real API errors passed.');
