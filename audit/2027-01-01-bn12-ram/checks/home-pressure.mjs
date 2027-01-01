// Replay an offloaded caller and a real share handoff; no running game/save required.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {main as dispatch} from '../../../bin/serverRun.js';
import {main as corporation} from '../../../bin/corpRun.js';
import {main as snapshot} from '../../../bin/getServerAvailRam.js';
import * as current from '../../../utils.js';

const root = new URL('../../../',import.meta.url);
function before(path) {
  const source = execFileSync('git',['show','2f9b0bf:'+path],{cwd:root,encoding:'utf8'})
    .replace("'./purchase-guard.js'",JSON.stringify(new URL('purchase-guard.js',root).href));
  return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}
const previous = await before('utils.js'), old = await before('bin/serverRun.js');
let now = 0;
const realNow = Date.now;
Date.now = () => now;

function home({capacity=256,base=20,sharing=true}={}) {
  let worker = sharing, used = base + (worker ? 42*4.1 : 0), sequence = 100;
  const live = new Set(), replies = new Map(), listeners = new Map(), batches = [], calls = [];
  const free = () => +(capacity-used).toFixed(2);
  const ns = {
    print(){}, getHostname:()=> 'daemon-19', scan:()=>[], hasRootAccess:()=>true, scp:()=>true,
    getServerMaxRam:()=>capacity, getServerUsedRam:()=>used, getHackTime:()=>1000,
    getGrowTime:()=>3000, getWeakenTime:()=>4000,
    getRunningScript:pid=>pid===37 && worker ? {server:'home',filename:'bin/share.js',args:['--owner',4],threads:42,ramUsage:4.1} : null,
    isRunning:pid=>pid===37 ? worker : live.has(pid),
    kill(pid){assert.equal(pid,37); assert(worker); worker=false; used-=42*4.1;return true;},
    async sleep(ms){now+=ms;},
    getPortHandle:id=>({empty:()=>!replies.has(id),read:()=>replies.get(id),
      nextWrite:()=>new Promise(resolve=>listeners.set(id,resolve)),
      write:v=>{replies.set(id,v);listeners.get(id)?.();listeners.delete(id);}}),
    getScriptRam:file=>({'bin/corpRun.js':23.6,'bin/getServerAvailRam.js':1.7,'bin/serverRun.js':4.9}[file]),
    getFunctionRamCost:name=>name==='baseCost'?1.6:name.startsWith('corporation.get')?10:20,
    exec(file,host,options,...args){
      assert.equal(host,'home');
      if(file.startsWith('/Remote/')){
        used+=options.threads*(file.includes('hack')?1.70:1.75);
        assert(free()>=0);
        batches.push(options.threads);
        return ++sequence;
      }
      let allocated=options.ramOverride??ns.getScriptRam(file);
      calls.push([file,allocated]);
      if(allocated>free())return 0;
      used+=allocated;
      const pid=++sequence;
      live.add(pid);
      queueMicrotask(async()=>{
        let exit;
        const adjust=n=>{
          if(n-allocated<=free()+1e-9){used+=n-allocated;allocated=n;}
          return allocated;
        };
        const entry=file==='bin/corpRun.js'?corporation:snapshot;
        await entry({...ns,pid,args,ramOverride:adjust,atExit:f=>exit=f,
          corporation:{getCorporation:()=>{assert(allocated>=11.6);return {funds:100};}}});
        exit(); live.delete(pid); used-=allocated;
      });
      return pid;
    }};
  async function wave(main,prep,full=0,competing=0){
    let exit;
    used+=4.9;
    const args=[false,'target',prep,0,0,0,0,0,0,1,1,1,1,full,false,JSON.stringify({owner:4,pids:[37]}),100];
    await main({...ns,pid:99,args,atExit:f=>exit=f,sleep:async()=>{used+=competing;competing=0;}});
    exit();used-=4.9;
    return replies.get(99);
  }
  return {ns,wave,calls,free,batches,sharing:()=>worker};
}

try {
  const legacy=home();
  await legacy.wave(old.main,30);
  assert.equal(legacy.free(),11.3);
  assert(legacy.sharing());
  await assert.rejects(previous.corpRun(legacy.ns,'getCorporation'),/Cannot launch bin\/corpRun.js on home after 10s/);
  assert.equal(legacy.calls.length,1001);
  const fixed=home();
  await fixed.wave(dispatch,30);
  assert.deepEqual(fixed.batches,legacy.batches);
  assert.equal(fixed.sharing(),false);
  assert.equal(fixed.free(),183.5);
  assert.deepEqual(await current.corpRun(fixed.ns,'getCorporation'),{funds:100});
  assert.deepEqual(fixed.calls,[['bin/corpRun.js',11.6]]);
  const tight=home({base:244.4,sharing:false});
  assert.deepEqual(await current.corpRun(tight.ns,'getCorporation'),{funds:100});
  assert.equal(tight.free(),11.6);
  await assert.rejects(current.corpRun(tight.ns,'getCorporation','--cash-plan'),/needs 23.60 GB, 11.60 GB free/);
  const blocked=home({base:249,sharing:false});
  await assert.rejects(current.corpRun(blocked.ns,'buyMaterial','Tobacco','Aevum','Plants',0),/needs 23.60 GB, 7.00 GB free/);
  assert(blocked.calls.length<60);
  const enough=home({base:192,sharing:false}); // 64 GB after a wave: room for managers and helpers.
  assert(await current.canFitOnHome(enough.ns,32));
  assert(!await current.canFitOnHome(enough.ns,32.1));
  const full=home({base:256,sharing:false});
  assert.equal((await full.wave(dispatch,0,1)).lastpid,0); // undefined means the kernel itself to isRunning().
  await assert.rejects(current.getServerAvailRam(full.ns,'home'),/free RAM unavailable/);
  assert(full.calls.length<60,'The free RAM request must never recursively probe its own failure');
  // A second job arrives between batches. Do not split the next batch or overwrite its predecessor's PID.
  const busy=home({capacity:512,sharing:false});
  const result=await busy.wave(dispatch,0,60,230);
  assert.equal(result.batches,27);
  assert.equal(busy.batches.length,4*result.batches);
  assert.equal(result.lastpid,100+busy.batches.length);
  assert(busy.free()>=64);
  console.log('Reproduced 10s home timeout. Same prep now fits with the reserve; tight reads, timeout reporting, placement and mid-wave pressure pass.');
} finally {Date.now=realNow;}
