// Run the game's acceptance check and Netscript implementation with an in-memory player.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {official, callInternal} from '../../2026-12-01-v3.0.2/checks/engine-adapter.mjs';
import {NEUROFLUX} from '../../../donation-favor.js';

const read = file => readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
function section(src,start,end) {
  const a=src.indexOf(start), b=src.indexOf(end,a+1);
  assert(a>=0 && b>a,start);
  return src.slice(a,b);
}
const Genesis="Stanek's Gift - Genesis", church='Church of the Machine God';
const augNames={NeuroFluxGovernor:NEUROFLUX,StaneksGift1:Genesis};
const check=section(official('CotMG/Helper.tsx'),'export function canAcceptStaneksGift()', '\n}');
const stanek=official('NetscriptFunctions/Stanek.ts');
const code=stripTypeScriptTypes(check+'\n}\n'+stanek.slice(stanek.indexOf('export function NetscriptStanek()'))).replace(/^export /gm,'');
const build=Function('Player','AugmentationName','FactionName','Factions','joinFaction','applyAugmentation','helpers',
  code+'; return NetscriptStanek();');
const pilot=read('autopilot.js'),ascend=read('ascend.js');
async function run({installed=[],queued=[],node=8,sf13=true,manual=false,skip=false}={}) {
  const names=items=>items.map(name=>({name}));
  const player={money:16e9,skills:{hacking:932,strength:1500,defense:1600,dexterity:1700,agility:1400},
    factions:installed.includes(Genesis)?[church]:[],augmentations:names(installed),queuedAugmentations:names(queued),
    canAccessCotMG:()=>sf13||node===13,hasAugmentation:name=>player.augmentations.some(aug=>aug.name===name)};
  const state={events:[],logs:[]};
  const api=build(player,augNames,{ChurchOfTheMachineGod:church},{[church]:{isMember:player.factions.includes(church)}},
    faction=>{faction.isMember=true;player.factions.push(church);},
    aug=>{player.augmentations.push(aug);state.events.push('installed');},
    {log(){},errorMessage:(_,message)=>new Error(message)});
  const files=player.canAccessCotMG()?{4:3,13:1}:{4:3};
  const bindings={player,ns:{stanek:{acceptGift:()=>callInternal(api.acceptGift,{})},isRunning:()=>false},
    unlockedSFs:files,dictSourceFiles:files,options:{'skip-staneks-gift':skip},NEUROFLUX,augStanek:Genesis,augTRP:'The Red Pill',
    getOwnedAugs:async()=>[...installed],resetInfo:{currentNode:node},bitNodeMults:{DaedalusAugsRequirement:30},
    log:(_,msg)=>state.logs.push(msg),formatMoney:String,stanekRun:async(_,method)=>callInternal(api[method],{}),
    runScriptSomewhere:async(_,file,persistent,args)=>{
      if(file==='stanek.js')assert(player.hasAugmentation(Genesis));
      if(file==='faction-manager.js')state.ignored=args.includes('--ignore-stanek');
      state.events.push(file);return 11;
    }};
  if(manual) {
    await Function(...Object.keys(bindings),'return (async()=>{let pid;'+
      section(ascend,'  // STEP 3:','  // If we are not slated')+'})();')(...Object.values(bindings));
  } else {
    const startup=section(pilot,'  async function startUp(ns)','    const runLog = await recordBnStart');
    state.count=await Function(...Object.keys(bindings),`
      let installedAugmentations=[],playerInstalledAugCount;
      ${section(pilot,'  async function maybeAcceptStaneksGift','  /** Checks if the BN is complete')}
      ${section(pilot,'  function lowestCombatSkill','  async function checkOnDaedalusStatus')}
      ${startup}
        return playerInstalledAugCount;
      }
      return startUp(ns);`)(...Object.values(bindings));
  }
  assert.equal(new Set(player.augmentations.map(a=>a.name)).size,player.augmentations.length);
  return state;
}
const fresh=await run();
assert.deepEqual(fresh.events,['installed','stanek.js']);
assert.equal(fresh.count,1);
assert(fresh.logs.some(s=>s.includes('1/30 installed')&&s.includes('1400/1500')));
assert.deepEqual((await run({installed:[NEUROFLUX],queued:[NEUROFLUX,NEUROFLUX]})).events,fresh.events);
assert.deepEqual((await run({installed:[Genesis,'BitWire']})).events,['stanek.js']);
assert.deepEqual((await run({sf13:false})).events,[]);
assert.deepEqual((await run({node:13,sf13:false})).events,fresh.events);
for (const config of [{installed:['BitWire']},{queued:['BitWire']},{installed:[NEUROFLUX],queued:['BitWire']}]) {
  assert.deepEqual((await run(config)).events,[]);
  assert.deepEqual((await run({...config,manual:true})).events,['faction-manager.js']);
}
assert.deepEqual((await run({manual:true})).events,['installed','faction-manager.js']);
const skipped=await run({manual:true,skip:true});
assert.equal(skipped.ignored,true);
assert.deepEqual(skipped.events,['faction-manager.js']);

// A direct purchase command must protect the remaining opportunity, not block an already locked save.
function buyer(ownedAugmentations,ignore=false) {
  const purchase=section(read('faction-manager.js'),'  if (options.purchase && 13 in effectiveSourceFiles','  } else if (!ignorePlayerData)');
  return Function('ownedAugmentations','strNF','ignore',`
    return (async()=>{
      const options={purchase:true,'ignore-stanek':ignore},effectiveSourceFiles={13:1},purchaseableAugs=['BitWire'],
        ns={write(){}},output_file='',log=()=>{},purchaseDesiredAugs=async()=>{bought=true;};
      let bought=false;
      ${purchase}}
      return bought;
    })();`)(ownedAugmentations,NEUROFLUX,ignore);
}
assert.equal(await buyer([NEUROFLUX,NEUROFLUX]),false);
assert.equal(await buyer([]),false);
assert.equal(await buyer([],true),true);
assert.equal(await buyer(['BitWire']),true);
assert.equal(await buyer([Genesis]),true);
console.log('Official Stanek eligibility, Genesis before purchases, locked saves, direct ascends and standalone purchase guards passed.');
