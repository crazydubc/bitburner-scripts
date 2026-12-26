import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import * as routes from '../../../faction-route-planner.js';
import {evaluateAugmentationReset} from '../../../augmentation-reset-policy.js';
import {buildAscendArgs, getFreshDonationFavorProgress, NEUROFLUX} from '../../../donation-favor.js';

const read = file => readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
const before = file => execFileSync('git', ['show', '0f79dcb:' + file], {encoding:'utf8'});
function section(code, start, end) {
  const a = code.indexOf(start), b = code.indexOf(end, a + 1);
  assert(a >= 0 && b > a, start);
  return code.slice(a, b);
}

// Execute the player's actual worker through a full plan, with a clock for its rep-rate probes.
async function worker({node=8, faction='NiteSec', joined=true, offer=true, city='Sector-12',
    initial={type:'CRIME',crimeType:'Homicide'}, karma=-2e6, rep=0, stats={hacking:1.1}, old=false}={}) {
  let now = 15_000_000, work = initial;
  const events=[], aug = faction === 'Daedalus' ? 'The Red Pill' : 'BitWire';
  const player={money:16e9,city,factions:joined?[faction]:[],numPeopleKilled:100,
    skills:{hacking:2600,strength:500,defense:500,dexterity:500,agility:500},mults:{faction_rep:1}};
  const reads={
    getAugmentationsFromFaction:name=>offer && name===faction ? [aug] : [],
    getAugmentationRepReq:()=>50000,getAugmentationStats:()=>stats,
    getAugmentationPrereq:()=>[],getFactionFavor:()=>0,getFactionRep:()=>rep,getCrimeChance:()=>1,
  };
  const bindings={...routes,Date:{now:()=>now},findPids:async()=>[7],getActiveSourceFiles:async()=>({4:3,5:1}),
    getReset:async()=>({currentNode:node,lastAugReset:1000}),getBNMults:async()=>({DaedalusAugsRequirement:30}),
    getPlayerInfo:async()=>player,getOwnedAugs:async()=>[],hasBladeburnerAccess:()=>false,
    corpRun:async()=>false,formatDuration:String,log:()=>{},getErrorInfo:e=>{throw e;},
    singReadMany:async(_,fn,names)=>Object.fromEntries(names.map(n=>[n,reads[fn](n)])),
    singRun:async(_,fn,name,type)=>{
      switch(fn) {
        case 'checkFactionInvitations':return [];
        case 'getCurrentWork':return work;
        case 'getFactionWorkTypes':return ['hacking'];
        case 'workForFaction':work={type:'FACTION',factionName:name,factionWorkType:type};break;
        case 'getFactionRep':return rep;
        case 'universityCourse':work={type:'CLASS',location:name,classType:type};break;
        case 'commitCrime':work={type:'CRIME',crimeType:name};break;
        case 'stopAction':work=null;break;
        default:throw Error(fn);
      }
      events.push(fn);return fn==='commitCrime'?3000:true;
    },runScriptLocal:async()=>true};
  const code=(old?before:read)('work-for-faction2.js').replace(/^import [\s\S]*?from '[^']+';/gm,'').replace(/^export /gm,'');
  const main=Function(...Object.keys(bindings),code+';return main;')(...Object.values(bindings));
  const stop=Symbol();
  await assert.rejects(main({getScriptName:()=> 'work-for-faction2.js',getFavorToDonate:()=>node===8?0:150,
    args:['--fast-crimes-only','--get-invited-to-every-faction'],heart:{break:()=>karma},
    sleep:async ms=>{if(ms>1200)throw stop;now+=ms;if(work?.type==='FACTION')rep+=ms/10;}}),e=>e===stop);
  return {work,events};
}
assert.equal((await worker({old:true})).work.crimeType,'Homicide','Reproduce the old idle loop');
assert.equal((await worker()).work.factionName,'NiteSec');
assert.equal((await worker({faction:'Daedalus'})).work.factionName,'Daedalus');
assert.equal((await worker({offer:false})).work.classType,'Computer Science');
assert.equal((await worker({offer:false,city:'Ishima'})).work,null);
assert.deepEqual((await worker({offer:false,initial:{type:'COMPANY'}})).events,[]);
assert.equal((await worker({faction:'Slum Snakes',joined:false,karma:0,initial:null})).work.crimeType,'Homicide');
assert.equal((await worker({faction:'Slum Snakes',joined:false,karma:0,stats:{hacking:1,strength:1.2}})).work.classType,'Computer Science');
assert.equal((await worker({faction:'Tetrads',joined:false,city:'Chongqing'})).work,null);
assert.equal((await worker({node:4,offer:false,initial:null})).work.crimeType,'Homicide');

// Run the scheduler, wealth checks, installation policy and ascend handoff against one offloaded save.
function pilot(old=false, installed=30) {
  const src=(old?before:read)('autopilot.js');
  const live={cash:16e9,stocks:0,elapsed:14_400_000,logs:[],ascends:[],sells:0,reserve:0,installed,
    factions:[],augs:['BitWire','Cranial Signal Processors - Gen I','DataJack',NEUROFLUX,NEUROFLUX]};
  const ns={getHostname:()=> 'foodnstuff',getScriptName:()=> 'autopilot.js',sleep:async()=>{},
    stock:{has4SData:()=>false},getServerMoneyAvailable:()=>live.cash};
  const func=Function('live','ns','evaluateAugmentationReset','buildAscendArgs','NEUROFLUX','getFreshDonationFavorProgress',`
    const resetInfo={currentNode:8,lastAugReset:1000},Date={now:()=>live.elapsed+1000};
    const STAGGER=1000,MAX_AUGMENTATION_WAIT=14_400_000,bitNodeMults={DaedalusAugsRequirement:30,
      FourSigmaMarketDataCost:1,FourSigmaMarketDataApiCost:1,ScriptHackMoneyGain:0,ScriptHackMoney:0.3};
    const installedAugmentations=Array.from({length:live.installed},(_,i)=>'Installed '+i),playerInstalledAugCount=live.installed,
      unlockedSFs={4:3},wdHack=null,augTRP='The Red Pill',have4sApi=false,shouldIntelFarm=false,
      resetDecisionState={},factionManagerOutputFile='queue',augMomentum={lastAugCount:0,bestRate:0,nextExpectedAug:0};
    let lastBn8Investment=-Infinity,nextBn8Progress=0;
    let alreadyJoinedDaedalus=false,autoJoinDaedalusUnavailable=false,reservingMoneyForDaedalus=false,
      disableStockmasterForDaedalus=false,currentMoneyReserve=0,reservedPurchase=0,lastInvestmentDeadline,
      nextInvestmentDeadlineAttempt=0,lastFactionManagerWarning=0,lastResetDecisionLog='',nextResetDecisionLog=0;
    const getTimeInAug=()=>live.elapsed,getAugmentationCycleStart=()=>1000,getTimeInBitnode=()=>36e6,
      getReserve=async()=>live.reserve,setReserve=async(_,n)=>live.reserve=n,shouldUpgradeHacknet=()=>false,
      doSCP=async()=>{},resetAugTrackersIfNeeded=()=>{},noteMilestones=async()=>{},getPlayerMoney=()=>live.cash,
      log=(_,line)=>live.logs.push(line),formatMoney=String,formatDuration=String,bbRun=async()=>false,
      singRun=async()=>true,shouldImproveHacking=()=>false,
      launchScriptHelper=async(_,name,args)=>{if(name==='stockmaster.js'&&args[0]==='--liquidate-once')live.sells++;},
      runScriptLocal=async(_,name,persist,args)=>{
        if(name==='bin/infiltration-control.js')return false;
        if(name==='ascend.js')live.ascends.push(args);return true;
      };
    ns.read=()=>JSON.stringify({generated_at:Date.now(),current_node:8,last_aug_reset:1000,affordable_augs:live.augs,
      awaiting_install_augs:[],total_aug_cost:12e9,total_rep_cost:3e9,reset_planning:{version:1,readyUtility:12,
        wealth:live.cash+live.stocks,hacking:2600,reputation:{},goals:[]}});
    ${section(src,'  const periodicScripts = [','  let kernelStartTime')}
    ${section(src,'  async function manageReservedMoney(','  async function checkOnRunningScripts(')}
    ${section(src,'  function updateAugMomentum(','  /** Logic to determine whether we should keep running')}
    return async ()=>{
      const player={money:live.cash,factions:live.factions,skills:live.skills??{hacking:2600}};
      await manageReservedMoney(ns,player,live.stocks??0);
      await checkOnDaedalusStatus(ns,player,live.stocks);
      await maybeInstallAugmentations(ns,player,live.stocks!==null);
      return {held:reservingMoneyForDaedalus,disabled:disableStockmasterForDaedalus,
        programs:periodicScripts.find(s=>s.name==='/Tasks/program-manager.js').shouldRun()};
    };`);
  return {live,step:func(live,ns,evaluateAugmentationReset,buildAscendArgs,NEUROFLUX,getFreshDonationFavorProgress)};
}
let p=pilot(true);
assert.equal((await p.step()).held,true);
assert(p.live.logs.some(s=>s.includes('Time to install (hard-cap)')));
assert.equal(p.live.ascends.length,0);
p=pilot();
assert.deepEqual(await p.step(),{held:false,disabled:false,programs:true});
assert.equal(p.live.reserve,8e9);
assert.deepEqual(p.live.ascends,[['--install-augmentations',true,'--on-reset-script','autopilot.js']]);
p=pilot();p.live.elapsed=600_000;
await p.step();
assert.equal(p.live.ascends.length,0);
assert.equal(p.live.reserve,8e9);
p.live.cash=250e6;
assert.equal((await p.step()).programs,false);
p.live.cash=16e9;p.live.stocks=85e9;p.live.elapsed=14_400_000;
assert.deepEqual(await p.step(),{held:true,disabled:true,programs:false});
assert.equal(p.live.sells,1);
assert.equal(p.live.ascends.length,0);
assert(!p.live.logs.some(s=>s.includes('Time to install')));
p.live.stocks=null;
assert.equal((await p.step()).held,true);
assert.equal(p.live.reserve,100e9);
p.live.cash=99.99e9;p.live.stocks=0;p.live.elapsed=900_000;
assert.equal((await p.step()).disabled,false,'A small liquidation shortfall must let trading restart');
await p.step();
assert.equal(p.live.reserve,8e9);
p.live.cash=101e9;
assert.equal((await p.step()).held,true);
p.live.factions=['Daedalus'];p.live.elapsed=14_400_000;
assert.equal((await p.step()).held,false);
assert.equal(p.live.ascends.length,0,'Do not drop a funded membership before The Red Pill');
p.live.augs=['The Red Pill'];
await p.step();assert.equal(p.live.ascends.length,1);
p=pilot();p.live.cash=16e9;p.live.stocks=85e9;p.live.elapsed=600_000;
p.live.skills={hacking:900,strength:2000,defense:1500,dexterity:1500,agility:1499};
assert.equal((await p.step()).held,false);
assert.equal(p.live.sells,0,'One combat skill below threshold must prevent liquidation');
p.live.skills.agility=1500;
assert.equal((await p.step()).held,true);
assert.equal(p.live.sells,1,'All four combat skills meet the alternative Daedalus gate');
p=pilot(false,97);
Object.assign(p.live,{cash:4e9,stocks:20.2e9,skills:{hacking:16000,strength:26000,defense:26000,dexterity:26000,agility:26000}});
await p.step();
assert.equal(p.live.ascends.length,0,'The four-hour timer must not wipe an active BN8 portfolio');
assert.equal(p.live.reserve,0,'No unfunded cash lock');
assert(p.live.logs.some(line=>line.includes('75800000000 to go')));
p.live.stocks=0;p.live.cash=24.2e9;p.live.elapsed+=60_000;
await p.step();
assert.equal(p.live.ascends.length,0,'Allow reinvesting after sales');
p.live.stocks=75.8e9;
assert.equal((await p.step()).disabled,true);
assert.equal(p.live.reserve,100e9,'Protect the full invitation before selling');
assert.equal(p.live.sells,1);
assert.equal(p.live.ascends.length,0);
console.log('Reproduced old BN8 Homicide and false hard-cap loop. Worker, trading budget, liquidation, Daedalus and ascend handoff passed.');
