// Paired BN8 replay, not a live-save prediction. From the repository root:
// node audit/2026-12-26-bn8-market/market-replay.mjs ../bitburner-engine-3.0.2 0a97f3a 12
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const read = name => readFileSync(resolve(process.argv[2], 'src', name + '.ts'), 'utf8');
const strip = s => stripTypeScriptTypes(s.replace(/^import .*;$/gm, '')).replace(/^export /gm, '');
const market = read('StockMarket/StockMarket');
const enums = read('StockMarket/Enums');
// Run official price, cycle, spread, transaction cost, commission and forecast impact code.
// No player limit orders, other scripts, off-line ticks or darknet volatility boosts.
const init = Function('Math', 'Date', 'LocationName', 'makeSerializable',
  'const CONSTANTS={MilliPerCycle:200};\n' + strip(read('utils/helpers/getRandomIntInclusive') + '\n' + enums.slice(enums.indexOf('export const StockSymbol')) +
    '\n' + read('StockMarket/data/Constants') + '\n' + read('StockMarket/Stock') + '\n' +
    read('StockMarket/data/InitStockMetadata') + '\n' + read('StockMarket/StockMarketHelpers') + '\n' +
    market.slice(market.indexOf('export function getDefaultEmptyStockMarket'), market.indexOf('export function placeOrder')) +
    market.slice(market.indexOf('export function initStockMarket()'))) +
  `const processOrders=()=>{},scaleDarknetVolatilityIncreases=()=>{},
    getDarknetVolatilityMult=()=>1,PositionType={Long:'L',Short:'S'},OrderType={};
  initStockMarket();
  return {book:SymbolToStockMap, step:()=>processStockPrices(30),cost:getBuyTransactionCost,
    gain:getSellTransactionGain, move:processTransactionForecastMovement};`);
const baseline = execFileSync('git', ['show', (process.argv[3] ?? '0a97f3a') + ':stockmaster.js'], {encoding:'utf8'});
const current = readFileSync('stockmaster.js', 'utf8');
const pilot = readFileSync('autopilot.js','utf8');
const flags = Function('resetInfo','return (' + pilot.slice(pilot.indexOf('name: "stockmaster.js"')).match(/args: (.*)/)[1] + ')()')({currentNode:8});
const configured = Object.fromEntries(flags.flatMap((s,i)=>i%2?[]:[[s.slice(2),flags[i+1]]]));
const runs = Number(process.argv[4] ?? 12);
const stop = Symbol('stop');
function trader(src) {
  const body = src.replace(/^import\s+\{[\s\S]*?\}\s+from '\.\/utils\.js'\s*/, '').replace(/^export /gm, '');
  return Function('bindings', `const {getConfiguration,getActiveSourceFiles,getBNMults,getReserve,hasTixApi,
    getPlayerInfo,getReset,findPids,Date,purchase,stockRun}=bindings;
    const formatMoney=String,formatNumberShort=String,formatDuration=String;\n` + body + ';return main;');
}
async function trial(build, seed, with4S, options={}) {
  let tick = 0, cash = 10.25e9, access = with4S, data = with4S, trades = 0, first4S = null;
  const rng = Object.create(Math);
  rng.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32);
  const now = () => (tick + 1) * 6000;
  class Clock {static now = now; getTime() {return now();}}
  const {book,step,cost,gain,move} = init(rng,Clock,new Proxy({},{get:(_,name)=>name}),()=>[]);
  const symbols = Object.keys(book);
  assert.equal(symbols.length,33);
  const held = () => Object.values(book).reduce((sum,s) =>
    sum + (s.playerShares ? gain(s,s.playerShares,'L') : 0) +
          (s.playerShortShares ? gain(s,s.playerShortShares,'S') : 0), 0);
  // A mature node with its 8b portfolio reserve and the casino completed.
  const reserve = () => Math.max(0,8e9-held());
  const readers = {
    getAskPrice:s=>s.getAskPrice(),getBidPrice:s=>s.getBidPrice(),getMaxShares:s=>s.maxShares,
    getVolatility:s=>s.mv/100,getForecast:s=>s.getAbsoluteForecast()/100,
    getPosition:s=>[s.playerShares,s.playerAvgPx,s.playerShortShares,s.playerAvgShortPx],
  };
  function trade(method,sym,n) {
    const s=book[sym], long=method.endsWith('Stock'), side=long?'L':'S';
    const count=long?'playerShares':'playerShortShares', avg=long?'playerAvgPx':'playerAvgShortPx';
    const buy=method.startsWith('buy'), price=buy===long?s.getAskPrice():s.getBidPrice();
    assert(Number.isSafeInteger(n) && n>0);
    if (buy) {
      const bill=cost(s,n,side);
      if (bill>cash-reserve()) return 0;
      assert(s.playerShares+s.playerShortShares+n<=s.maxShares);
      s[avg]=(s[avg]*s[count]+price*n)/(s[count]+n);
      s[count]+=n;cash-=bill;
    } else {
      assert(n<=s[count]);
      cash+=gain(s,n,side);s[count]-=n;
      if (!s[count]) s[avg]=0;
    }
    assert(!s.playerShares || !s.playerShortShares);
    move(s,n);trades++;
    return price;
  }
  const main=build({
    Date:Clock, getConfiguration:(_,schema)=>({...Object.fromEntries(schema),...options,disableHud:true}),
    getActiveSourceFiles:()=>({8:3}),getBNMults:()=>({FourSigmaMarketDataCost:1,FourSigmaMarketDataApiCost:1}),
    getReserve:reserve,hasTixApi:()=>true,getPlayerInfo:()=>({money:cash}),getReset:()=>({currentNode:8,lastNodeReset:0}),
    findPids:()=>[],purchase:(_,ns,method,args)=>{
      if (method.startsWith('purchase4S')) {
        const api=method.endsWith('Api'),bill=api?25e9:1e9;
        if ((api&&!data)||bill>cash-reserve()) return {result:false};
        if (api) {access=true;first4S=tick;} else data=true;
        cash-=bill;return {result:true};
      }
      return {result:trade(method,...args)};
    },stockRun:(_,method,...args)=>{
      if (method==='getSymbols') return [...symbols];
      if (method.startsWith('sell')) return trade(method,...args);
      if (args.length>1) return Object.fromEntries(args.map(sym=>[sym,readers[method](book[sym])]));
      return readers[method](book[args[0]]);
    },
  });
  let reached = false;
  try {
    await main({disableLog(){},print(){},tprint(){},toast(){},write(){},args:[],getScriptName:()=>'stockmaster.js',
      stock:{has4SData:()=>data,has4SDataTixApi:()=>access},getMoneySources:()=>({sinceInstall:{casino:10e9}}),
      sleep(){
        if (cash+held()>=100.1e9) {reached=true;throw stop;}
        if (tick>=4800) throw stop;
        tick++;step();
      }});
  } catch (e) {if(e!==stop)throw e;}
  return {reached,minutes:tick/10,trades,first4SMinute:first4S===null?null:first4S/10,wealth:Math.round((cash+held())/1e8)/10};
}
const old=trader(baseline), next=trader(current);
for(const with4S of [true,false]) {
  const rows=[];
  for(let i=0;i<runs;i++) {
    const seed=1009+i*172621;
    rows.push({seed,before:await trial(old,seed,with4S),after:await trial(next,seed,with4S,configured)});
  }
  console.log(JSON.stringify({with4S,rows}));
}
