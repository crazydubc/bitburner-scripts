// One market cycle = 10 seconds. Fixed market, employee stats and morale; no live save.
// Reconstruct the reported public BN7 stall; all five phases and live home guards run.
// Unknown employee attributes and markets are deterministic, not a recreation of the save.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {Division,Warehouse,Material,MaterialInfo,materialNames,industry,sale,bare,build,section,source,CorpEmployeeJob} from '../../2026-11-10-tobacco-warehouse/checks/tobacco-warehouse.mjs';
import {fixtures} from '../../2026-11-15-corporation-production/checks/cash-production.mjs';
import {main as homeHelper} from '../../../bin/corpRun.js';
import {getCorporationBribeReserve} from '../../../speedrun-policy.js';
const repo=new URL('../../../',import.meta.url), prev=execFileSync('git',['show','c61c9a5:corporation.js'],{cwd:repo,encoding:'utf8'}), current=readFileSync(new URL('corporation.js',repo),'utf8');
const cities=['Sector-12','Aevum','Volhaven','Chongqing','New Tokyo','Ishima'], h=cities[0], one=()=>1;
const C={secondsPerMarketCycle:10,officeInitialCost:4e9,officeInitialSize:3,warehouseInitialCost:5e9,warehouseSizeUpgradeCostBase:1e9,
 valuationLength:10,initialShares:1e9,fundingRoundShares:[.1,.35,.25,.2],fundingRoundMultiplier:[3,2,2,1.5],bribeThreshold:100e12,bribeAmountPerReputation:1e9};
const deps={CorpEmployeeJob,MaterialInfo,CityName:Object.fromEntries(cities.map((c,i)=>[i?c:'Sector12',c])),getRecordKeys:Object.keys,getRecordEntries:Object.entries,getRecordValues:Object.values,
 getKeyList:()=>[],constructorsForReviver:{},getRandomIntInclusive:()=>75,createEnumKeyedRecord:(keys,fn)=>Object.fromEntries(Object.values(keys).map(k=>[k,fn(k)]))};
const salary=Number(source('Corporation/data/Constants.ts').match(/employeeSalaryMultiplier = ([\d.]+)/)[1]);
const recoup=build('function '+section(source('Corporation/Division.ts'),'  calculateRecoupableValue():','  updateWarehouseSizeUsed(').trim(),{corpConstants:C,CityName:{Sector12:h},getRecordKeys:Object.keys},'calculateRecoupableValue');
const start=Date.now();let time=start;Date.now=()=>time;
const officeType=build(source('Corporation/OfficeSpace.ts'),deps,'OfficeSpace');
const pick=(k,next)=>Function('return ('+section(source('Corporation/data/IndustryData.ts'),'  [IndustryType.'+k+']: ','  [IndustryType.'+next+']: ').split(']: ')[1].trim().replace(/,$/,'')+')')();
const specs={Agriculture:pick('Agriculture','Refinery'),Chemical:pick('Chemical','Computers'),Tobacco:industry};
const Product=build(source('Corporation/Product.ts'),{...deps,IndustriesData:specs},'Product');
const seatCost=build(section(source('Corporation/helpers.ts'),'export function calculateOfficeSizeUpgradeCost(','export function calculateMaxAffordableUpgrade('),{corpConstants:C},'calculateOfficeSizeUpgradeCost');
const warehouseCost=build(section(source('Corporation/Actions.ts'),'export function upgradeWarehouseCost(','export function upgradeWarehouse('),{corpConstants:C},'upgradeWarehouseCost');
const LongTermFundsSources=build(source('Corporation/data/FundsSource.ts'),{},'LongTermFundsSources');
const upgrades=build(source('Corporation/data/CorporationUpgrades.ts'),{CorpUpgradeName:new Proxy({},{get:(_,n)=>n})},'CorpUpgrades');
const records=n=>upgrades[n.replaceAll(' ','')];

async function run(code,mult=.2,{funds=304.882e9,max=2160,deadline=10,limit=20}={}) {
 time=start;const bn=mult===1?3:mult===.2?7:13;
 const Corporation=build(source('Corporation/Corporation.ts'),{...deps,corpConstants:C,LongTermFundsSources,currentNodeMults:{CorporationValuation:mult}},'Corporation');
 const levels={'Smart Storage':10,'Smart Factories':1}, owned=new Set(['Warehouse API','Office API','Export','Market Research - Demand','Market Data - Competition']), research=new Set(), logs=[];
 const corp=Object.assign(Object.create(Corporation.prototype),{public:true,divisions:new Map(),funds,investorShares:bn===3?6e8:1e8,totalShares:bn===3?1.5e9:1e9,numShares:9e8,fundingRound:4,dividendRate:.01,
  state:{nextName:'START'},valuationsList:[],totalAssets:0,previousTotalAssets:0,numberOfOfficesAndWarehouses:0,valuation:0,expenses:1e6,revenue:4e6,
  getEmployeeCreMultiplier:()=>1+.1*(levels['Nuoptimal Nootropic Injector Implants']||0),getEmployeeChaMult:()=>1+.1*(levels['Speech Processor Implants']||0),getEmployeeIntMult:()=>1+.1*(levels['Neural Accelerators']||0),getEmployeeEffMult:()=>1+.1*(levels['FocusWires']||0),getScientificResearchMult:one,
  getProductionMultiplier:()=>1+.03*(levels['Smart Factories']||0),getSalesMult:()=>1+.01*(levels['ABC SalesBots']||0)});
 let i=0,min=funds,restores=[],restarts=0;
 const ns={format:{number:String},sleep:async()=>{},printf(){},ui:{renderTail(){}},clearLog(){}};
 const newOffice=(d,c,n=3)=>{const o=new officeType({city:c,size:n});Object.assign(o,{avgEnergy:100,avgMorale:100,totalExperience:0});d.offices[c]=o;corp.numberOfOfficesAndWarehouses++;};
 const newWh=(d,c,l=1)=>{const materials=Object.fromEntries(materialNames.map(n=>[n,new Material({name:n})]));
  d.warehouses[c]=Object.assign(Object.create(Warehouse.prototype),{city:c,level:l,size:100*l*(1+.1*levels['Smart Storage']),sizeUsed:0,materials,smartSupplyEnabled:false});corp.numberOfOfficesAndWarehouses++;};
 const newDiv=k=>{const d=Object.assign(Object.create(Division.prototype),specs[k],{name:k,industry:k,warehouses:{},offices:{},products:new Map(),numAdVerts:0,
  producedMaterials:specs[k].producedMaterials ?? [],researchPoints:0,researchFactor:specs[k].scienceFactor,awareness:0,popularity:0,lastCycleRevenue:0,lastCycleExpenses:0,thisCycleRevenue:0,thisCycleExpenses:0,
  getProductionMultiplier:one,getSalesMultiplier:one,getProductProductionMultiplier:one,getScientificResearchMultiplier:one,
  getEmployeeCreMultiplier:one,getEmployeeChaMultiplier:one,getEmployeeIntMultiplier:one,getEmployeeEffMultiplier:one,
  calculateRecoupableValue:recoup});
  newOffice(d,h);corp.divisions.set(k,d);return d;};
 const ag=newDiv('Agriculture');newWh(ag,h);Object.assign(ag,{numAdVerts:2,awareness:6.05,popularity:2.03,researchPoints:60});
 for(const c of cities){if(c!==h){newOffice(ag,c);newWh(ag,c);}const o=ag.offices[c],w=ag.warehouses[c];w.level=3;w.size=600;o.size=o.numEmployees=4;o.totalExperience=300;
  for(const j of ['Operations','Engineer','Business','Management'])o.employeeJobs[j]=o.employeeNextJobs[j]=1;
  o.calculateEmployeeProductivity(corp,ag);
  for(const [n,q] of [['Hardware',700],['AI Cores',620],['Real Estate',42000]])Object.assign(w.materials[n],{stored:q,averagePrice:w.materials[n].marketPrice});
  ag.updateWarehouseSizeUsed(w);}
 ag.calculateProductionFactors();corp.updateTotalAssets();corp.previousTotalAssets=corp.totalAssets;corp.valuation=243.253e9/.3*mult;corp.valuationsList=Array(10).fill(corp.valuation);
 const t=newDiv('Tobacco');newWh(t,h);Object.assign(t,{numAdVerts:1,awareness:3.015,popularity:1.005,researchPoints:1473});
 for (const city of cities) {
  if(city!==h){newOffice(t,city);newWh(t,city);}
  const o=t.offices[city],w=t.warehouses[city],n=city===h?10:3;
  Object.assign(o,{size:n,numEmployees:n,totalExperience:n*73.809});w.level=1;w.size=200;
  const jobs=city===h?[2,2,1,4,1]:[1,1,1,0,0];
  Object.values(CorpEmployeeJob).forEach(k=>o.employeeJobs[k]=o.employeeNextJobs[k]=0);
  ['Operations','Engineer','Business','Management','Research & Development'].forEach((k,i)=>o.employeeJobs[k]=o.employeeNextJobs[k]=jobs[i]);
  o.calculateEmployeeProductivity(corp,t);
  for(const [n,q] of [['Hardware',502.553],['AI Cores',101.555],['Real Estate',11536]])Object.assign(w.materials[n],{stored:q,averagePrice:w.materials[n].marketPrice});
  Object.assign(w.materials.Plants,{stored:195,quality:9.68});t.updateWarehouseSizeUsed(w);
  ag.warehouses[city].materials.Plants.exports.push({division:'Tobacco',city,amount:'(-IPROD-IINV/10)'});
 }
 t.calculateProductionFactors();
 for(const name of ['Prod v1','Prod v2','Prod v3']) {
  const p=new Product({name,createCity:h,designInvestment:1e9,advertisingInvestment:1e9});p.createProduct(1e6,t.offices[h].employeeProductionByJob);p.finishProduct(t);p.competition=60;t.products.set(name,p);
 }
 const info=d=>({name:d.name,industry:d.industry,cities:Object.keys(d.offices),products:[...d.products.keys()],maxProducts:3,makesProducts:!!d.makesProducts,numAdVerts:d.numAdVerts,
  researchPoints:d.researchPoints,thisCycleExpenses:d.thisCycleExpenses,lastCycleRevenue:d.lastCycleRevenue,lastCycleExpenses:d.lastCycleExpenses,awareness:d.awareness,popularity:d.popularity,productionMult:d.productionMult || 1});
 const company=()=>({public:true,divisions:[...corp.divisions.keys()],valuation:corp.valuation,investorShares:corp.investorShares,funds:corp.funds,expenses:corp.expenses,revenue:corp.revenue,nextState:corp.state.nextName,dividendRate:corp.dividendRate,numShares:corp.numShares,totalShares:corp.totalShares});
 const resize=()=>{for(const d of corp.divisions.values())for(const w of Object.values(d.warehouses))w.size=w.level*100*(1+.1*levels['Smart Storage']);};
 function spend(n,source){assert(n<=corp.funds+1,'spent unavailable funds on '+source);corp.loseFunds(n,source);}
 const rpc=(_,fn,...a)=>{
  if(['--first-design','--earning-line','--campaign','--line-capital','--cash-project','--cash-space','--design-office'].includes(a[0])){
    let cb,reply;
    return homeHelper({args:[fn,...a],pid:1,atExit:f=>cb=f,getPortHandle:()=>({write:r=>reply=r}),ramOverride:n=>n,
      getFunctionRamCost:f=>f==='baseCost'?1.6:f.includes('get')?10:20,
      corporation:new Proxy({},{get:(_,m)=>(...args)=>rpc(null,m,...args)})}).then(()=>{cb();assert.equal(typeof reply,'boolean');return reply;});
  }
  if(a[0]==='--batch'||a[0]==='--once'){const rows=JSON.parse(a[1]);if(a[0]==='--once')restores=rows.map(([d,c,m,,r])=>[d,c,m,r]);return rows.map(x=>rpc(_,fn,...x));}
  const [k,c,n,v,z]=a,d=corp.divisions.get(k),o=d?.offices[c],w=d?.warehouses[c],m=w?.materials[n],p=d?.products.get(n);
  switch(fn){
   case 'hasUnlock':return owned.has(k);case 'getUnlockCost':return k==='Export'?20e9:5e9;
   case 'purchaseUnlock':spend(rpc(_,'getUnlockCost',k),'upgrades');owned.add(k);return;
   case 'getConstants':return C;case 'getCorporation':return k==='--cash-plan'?{corporation:company(),offer:{round:5,funds:0},finishAt:deadline===null?0:start+deadline*3600e3}:company();
   case 'getInvestmentOffer':return {round:5,funds:0,shares:0};
   case 'getIndustryData':return specs[k];case 'expandIndustry':spend(specs[k].startingCost,'division');newDiv(k);return;
   case 'getDivision':return info(d);case 'expandCity':spend(4e9,'office');newOffice(d,c);return;
   case 'purchaseWarehouse':spend(5e9,'warehouse');newWh(d,c);return;case 'hasWarehouse':return !!w;
   case 'getOffice':return Object.fromEntries(['city','size','maxEnergy','maxMorale','numEmployees','avgEnergy','avgMorale','totalExperience','employeeProductionByJob','employeeJobs'].map(k=>[k,structuredClone(o[k])]));case 'getOfficeSizeUpgradeCost':return seatCost(o.size,n);case 'upgradeOfficeSize':spend(seatCost(o.size,n),'office');o.size+=n;return;
   case 'hireEmployee':return o.hireRandomEmployee(n||'Unassigned');case 'setJobAssignment':return o.autoAssignJob(n,v);
   case 'getWarehouse':return w;case 'getUpgradeWarehouseCost':return warehouseCost(w.level,1);case 'upgradeWarehouse':spend(warehouseCost(w.level,1),'warehouse');w.level++;resize();return;
   case 'getUpgradeLevel':return levels[k]||0;case 'getUpgradeLevelCost':{const rec=records(k);return rec.basePrice*rec.priceMult**(levels[k]||0);}
   case 'levelUpgrade':spend(rpc(_,'getUpgradeLevelCost',k),'upgrades');levels[k]=(levels[k]||0)+1;resize();return;
   case 'getHireAdVertCount':return d.numAdVerts;case 'getHireAdVertCost':return 1e9*1.06**d.numAdVerts;case 'hireAdVert':{
    spend(rpc(_,'getHireAdVertCost',k),'advert');const ad=1+.005*(levels['Wilson Analytics']||0);d.numAdVerts++;d.awareness=(d.awareness+3*ad)*1.005*ad;d.popularity=(d.popularity+ad)*1.01*ad;return;}
   case 'getMaterialData':return MaterialInfo[k];case 'getMaterial':return {...m,demand:owned.has('Market Research - Demand')?m.demand:undefined,competition:owned.has('Market Data - Competition')?m.competition:undefined};
   case 'buyMaterial':assert(Number.isFinite(v)&&v>=0);m.buyAmount=v;return;case 'sellMaterial':return sale.sellMaterial(m,String(v),String(z));
   case 'exportMaterial':{const material=w.materials[z];assert(corp.divisions.get(n)?.warehouses[v]);assert(!material.exports.some(e=>e.division===n&&e.city===v));material.exports.push({division:n,city:v,amount:a[5]});return;}
   case 'cancelExportMaterial': {const material=w.materials[z];material.exports=material.exports.filter(e=>e.division!==n||e.city!==v);return;}
   case 'hasResearched':return research.has(k+c);case 'getResearchCost':return 5e4;case 'research':research.add(k+c);d.researchPoints-=5e4;return;
   case 'issueDividends':corp.dividendRate=k;return;case 'throwParty':case 'buyTea':return true;
   case 'discontinueProduct':d.products.delete(c);return;
   case 'makeProduct':spend(v+z,'product development');d.products.set(n,new Product({name:n,createCity:c,designInvestment:v,advertisingInvestment:z}));return;
   case 'getProduct':return {...p,...p.cityData[c],productionCost:p.cityData[c].productionCost};
   case 'sellProduct':return sale.sellProduct(p,c,String(v),String(z),false);
   default:throw Error('unknown '+fn+' '+a);
  }
 };
 const manager=()=>Function('corpRun','log','recordRunEvents','getCorporationBribeReserve','mult','bn','limit',bare(code)+
  'bn3Reset=companyReset={currentNode:bn,lastAugReset:1,lastNodeReset:1};bnMults={CorporationValuation:mult,CorporationDivisions:limit/20};boostOrdersInitialized=true;updateHud=async()=>{};'+
  'return {prep,run:ns=>runCashPhase(ns,5),status:()=>cashPlan}')(rpc,(_,msg)=>logs.push(msg),async()=>{},getCorporationBribeReserve,mult,bn,limit);
 let api=manager();
 for(i=1;i<=max;i++){time=start+i*10000;if(i>1 && i%720===0){api=manager();restarts++;}
  for(const phase of ['START','PURCHASE','PRODUCTION','EXPORT','SALE']){
   corp.state.nextName=phase;
   if(await api.prep(ns))await api.run(ns);
   if(phase==='START'){
    let rev=0,exp=0;
    for(const d of corp.divisions.values()){
     for(const o of Object.values(d.offices)){Object.assign(o.employeeJobs,o.employeeNextJobs);o.calculateEmployeeProductivity(corp,d);o.totalSalary=salary*(o.numEmployees*(o.avgIntelligence+o.avgCharisma+o.avgCreativity+o.avgEfficiency)+o.totalExperience);}
     rev+=d.thisCycleRevenue;exp+=d.thisCycleExpenses;d.lastCycleRevenue=d.thisCycleRevenue/10;d.lastCycleExpenses=d.thisCycleExpenses/10;d.thisCycleRevenue=0;d.thisCycleExpenses=Object.values(d.offices).reduce((s,o)=>s+o.totalSalary,0);
    }
    corp.gainFunds(rev,'operating revenue');corp.loseFunds(exp+Math.max(0,rev-exp)*corp.dividendRate,'operating expenses');corp.revenue=rev/10;corp.expenses=exp/10;
    corp.updateTotalAssets();corp.cycleValuation=corp.determineCycleValuation();corp.determineValuation();min=Math.min(min,corp.funds);

   } else {
    for(const d of corp.divisions.values())d.resetImports(phase);
    for(const d of corp.divisions.values()){
     const [r,e]=d.processMaterials(1,corp);const [v]=d.processProducts(1,corp);d.thisCycleRevenue+=r+v;d.thisCycleExpenses+=e;

    }
    if(phase==='PURCHASE'){for(const row of restores)rpc(null,'buyMaterial',...row);restores=[];}
   }
  }

 }
 const b=x=>+(x/1e9).toFixed(2);
 return {restarts,bank:b(corp.funds),netM:(corp.revenue-corp.expenses)/1e6,agM:(ag.lastCycleRevenue-ag.lastCycleExpenses)/1e6,head:t.offices[h].size,ad:t.numAdVerts,levels,minCashB:b(min),rp:t.researchPoints,chemicalQuality:corp.divisions.get('Chemical')?.warehouses[h].materials.Chemicals.quality,chemicalRP:corp.divisions.get('Chemical')?.researchPoints,plantQuality:t.warehouses[h].materials.Plants.quality,products:[...t.products.values()].map(p=>[p.name,p.developmentProgress,p.rating,p.cityData[h].actualSellAmount]),chemical:corp.divisions.has('Chemical'),rotation:api.status().rotation,note:api.status().capitalNote};
}
const before=await run(prev),after=await run(current);
console.log(JSON.stringify({before,after}));
assert.equal(before.head,10);assert(!before.chemical);assert.equal(before.products.at(-1)[0],'Prod v3');
assert(after.chemical && after.head>10 && after.chemicalRP>0 && after.plantQuality>before.plantQuality);
assert(after.products.some(([name,progress,rating])=>progress===100 && rating>2*before.products[0][2]));
assert(after.netM>before.netM && after.minCashB>=5 && after.restarts===3);
for(const mult of [1,.001]) {
 const result=await run(current,mult,{max:120});
 assert(result.chemical && result.minCashB>=5);
 console.log(JSON.stringify({valuationMultiplier:mult,...result}));
}
for(const options of [{deadline:0},{funds:6e9},{limit:2}]) {
 const result=await run(current,.2,{max:60,...options});
 assert(!result.chemical,'No unaffordable, disallowed or end-of-node supplier');
 if(options.deadline===0 || options.funds===6e9) {
  assert.equal(result.head,10);assert.equal(result.ad,1);assert.equal(result.levels['Smart Factories'],1);
 }
 console.log(JSON.stringify({guard:options,head:result.head,minCashB:result.minCashB}));
}
console.log('Public BN7 stall, supply quality, low valuations, restarts, exit, cash and division limits passed.');

// The live guard must reject a new bill, changed price/lineup/phase, insufficient
// cash or RAM, and a private company before paying for either building upgrade.
for(const fn of ['upgradeOfficeSize','upgradeWarehouse'])for(const fault of ['none','bill','cash','price','lineup','phase','private','ram']) {
 const f=fixtures(current,{funds:100e12,restaurant:true}),l=f.lines.Tobacco,lineup=JSON.stringify([...l.products.keys()]);
 f.corp.nextState='EXPORT';f.costs.seats=seatCost;
 const quote=fn==='upgradeOfficeSize'?seatCost(l.offices[h].size,24):await f.act('getUpgradeWarehouseCost','Tobacco',h);
 const size=l.offices[h].size,level=l.warehouses[h].level;
 f.intervene(()=>{
  if(fault==='bill')f.lines.Restaurant.d.thisCycleExpenses=100e12;
  if(fault==='cash')f.corp.funds=5e9;
  if(fault==='price'){l.offices[h].size+=3;l.warehouses[h].level++;}
  if(fault==='lineup')l.products.delete('Prod v7');
  if(fault==='phase')f.corp.nextState='SALE';
  if(fault==='private')f.corp.public=false;
  if(fault==='ram')f.limitRam(23.6);
 });
 const result=fn==='upgradeOfficeSize'?
  await f.act(fn,'--design-office','Tobacco',quote,5e9,'EXPORT',lineup,h,24):
  await f.act(fn,'--cash-space','Tobacco',h,quote,7e9,lineup);
 assert.equal(result,fault==='none',fn+'/'+fault);
 assert.equal(f.calls.filter(([m])=>m===fn).length,fault==='none'?1:0);
 if(fault==='none')assert(fn==='upgradeOfficeSize'?l.offices[h].size===size+24:l.warehouses[h].level===level+1);
}
console.log('Office and warehouse live purchase guards passed.');
