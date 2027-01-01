// Actual engine TSX components in React 17/MUI 5. Game state and routing are fixture-controlled.
// node .../bn1-ui.mjs /path/to/engine /tmp/bitburner-terminal-ui-check
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createBn1UI, uiText} from '../../../bn1-ui.js';
import {clickInfiltrationElement as click, infiltrationModals} from '../../../infiltration-ui.js';
import {planBn1Augmentations, NF} from '../../../bn1-policy.js';
const engine=resolve(process.argv[2]),require=createRequire(resolve(process.argv[3],'package.json'));
const {JSDOM}=require('jsdom'),ts=require('typescript');
const dom=new JSDOM('<html><body><div id="root"></div></body></html>',{url:'http://localhost',pretendToBeVisual:true});
for(const name of ['window','document','navigator','HTMLElement','Node','DocumentFragment'])
  Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
const React=require('react'),ReactDOM=require('react-dom'),mui=require('@mui/material'),h=React.createElement;
const {Box,Button,Paper,Typography,TextField}=mui,root=document.getElementById('root');
const icon=React.forwardRef(({sx,fontSize,...props},ref)=>h('svg',{...props,ref}));
const Settings={theme:{primary:'#00ff00',primarydark:'#008800',money:'#ffff00',rep:'#cccccc',error:'#ff0000'},
  SuppressBuyAugmentationConfirmation:false,SuppressTravelConfirmation:false,DisableASCIIArt:true,
  Locale:'en',hideTrailingDecimalZeros:false,hideThousandsSeparator:false,fractionalDigits:3,CurrencySymbol:'$',CurrencySymbolAfterValue:false};
let rerender,route,receipt='',alive=true,installCount=0,tor=false,homeRam=8,priceMultiplier=1,drainOnPurchase=false;
const visitedLocations=[],committedCrimes=[];
const installed=new Map([[NF,3]]),purchases=[],faction={name:'CyberSec',playerReputation:1000};
const Player={money:10e9,city:'Sector-12',factions:['CyberSec'],factionInvitations:[],factionRumors:new Set(),exploits:[],queuedAugmentations:[],augmentations:[{name:NF,level:3}],entropy:0,
  canAfford:n=>Player.money>=n,hasAugmentation:name=>name!==NF&&Player.queuedAugmentations.some(q=>q.name===name),
  isAwareOfGang:()=>false,canAccessGrafting:()=>false,hasTorRouter:()=>tor,loseMoney:n=>Player.money-=n,
  getHomeComputer:()=>({maxRam:homeRam}),getUpgradeHomeRamCost:()=>1e6,bitNodeOptions:{},
  travel:dest=>{if(Player.money<200000)return false;Player.money-=200000;Player.city=dest;return true;}};
const Augmentations=Object.fromEntries(['BitWire','Tier 2',NF].map(name=>[name,{name,info:'Improves hacking skill.',stats:'+1% hacking',
  factions:['CyberSec'],prereqs:name==='Tier 2'?['BitWire']:[],getLevel:()=>3+Player.queuedAugmentations.filter(q=>q.name===NF).length}]));
const getAugCost=aug=>({moneyCost:(aug.name===NF?1e5:1e6)*priceMultiplier*1.9**Player.queuedAugmentations.length,repCost:1000});
let alertEvents;
const dialogBoxCreate=(text,options={})=>alertEvents.emit(text,options.canBeDismissedEasily??true);
const purchaseAugmentation=(_faction,aug)=>{
  const cost=getAugCost(aug).moneyCost;
  assert(Player.canAfford(cost));Player.money-=cost;purchases.push(aug.name);
  Player.queuedAugmentations.push({name:aug.name,level:aug.getLevel()+1});
  if(!Settings.SuppressBuyAugmentationConfirmation)dialogBoxCreate(`You purchased ${aug.name}. Its enhancements will not take effect until they are installed.`);
  rerender();
};
class EventEmitter {listeners=[];subscribe=fn=>{this.listeners.push(fn);return()=>{this.listeners=this.listeners.filter(f=>f!==fn);};};emit=(...args)=>this.listeners.forEach(fn=>fn(...args));}
const cache=new Map();
function load(path){
  path=resolve(engine,path);if(cache.has(path))return cache.get(path);
  const source=readFileSync(path,'utf8'),output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
  const exports={};cache.set(path,exports);
  Function('require','exports',output)(specifier=>{
    if(specifier==='react'||specifier.startsWith('@mui/material'))return require(specifier);
    if(specifier.startsWith('@mui/icons-material'))return specifier==='@mui/icons-material'?new Proxy({},{get:()=>icon}):{__esModule:true,default:icon};
    if(specifier==='tss-react/mui')return {makeStyles:()=>()=>()=>({classes:{modal:'modal',paper:'paper'}})};
    if(specifier==='@player')return {Player};
    if(specifier==='@enums')return {AugmentationName:{NeuroFluxGovernor:NF},FactionName:{},...locationEnums,...workEnums};
    if(specifier.endsWith('/GenericReviver'))return {makeSerializable:()=>[]};
    if(specifier.endsWith('/DarkNet/controllers/ServerGenerator'))return {romanNumeralEncoder:()=>{throw Error('Thread display is outside this BN1 fixture');}};
    if(specifier.endsWith('/JSONReviver'))return {constructorsForReviver:{}};
    if(specifier.endsWith('/Formulas'))return {calculateClassEarnings:()=>{throw Error('Course earnings are controlled by the fixture');}};
    if(specifier.endsWith('/EnumHelper'))return {isMember:()=>false};
    if(specifier.endsWith('/Crimes'))return {Crimes};
    if(specifier.endsWith('/Settings'))return {Settings};
    if(specifier.endsWith('/Augmentations'))return {Augmentations};
    if(specifier.endsWith('/AugmentationHelpers'))return {getAugCost,getAugLevel:aug=>aug.getLevel(),isRepeatableAug:aug=>aug.name===NF};
    if(specifier.endsWith('/FactionHelpers'))return {purchaseAugmentation};
    if(specifier.endsWith('/hooks'))return {useRerender:()=>{const[,set]=React.useState(0);return()=>set(v=>v+1);},useCycleRerender:()=>rerender};
    if(specifier.endsWith('/EventEmitter'))return {EventEmitter};
    if(specifier.endsWith('/Theme'))return {ThemeEvents:new EventEmitter()};
    if(specifier.endsWith('/DialogBox'))return {dialogBoxCreate};
    if(specifier.endsWith('/ServerHelpers'))return {getTorRouter:()=>tor=true};
    if(specifier.endsWith('/ServerPurchases'))return {purchaseRamForHomeComputer:()=>{Player.money-=1e6;homeRam*=2;}};
    if(specifier.endsWith('/Server/data/Constants'))return {ServerConstants:{HomeComputerMaxRam:1024}};
    if(specifier.endsWith('/BitNodeMultipliers'))return {currentNodeMults:{HomeComputerRamCost:1}};
    if(specifier.endsWith('MathNotation.json'))return {HomeRAMCost:{}};
    if(specifier.endsWith('/MathNotationOutput'))return {MathNotationOutput:()=>null};
    if(specifier.endsWith('/Constants'))return {CONSTANTS:{TorRouterCost:200000,TravelCost:200000,MilliPerCycle:200}};
    if(specifier.endsWith('/ExportBonus'))return {canGetBonus:()=>false};
    if(specifier.endsWith('/GameRoot')||specifier.endsWith('/Router'))return {Page:{City:'City',Travel:'Travel',StockMarket:'StockMarket',Location:'Location',Work:'Work'},Router:{toPage:(page,options)=>{
      if(page==='Location'){
        const location=options.location;visitedLocations.push(location.name);
        route(location.types.includes(locationEnums.LocationType.Slums)?'Slums':
          location.types.includes(locationEnums.LocationType.TechVendor)?'Shop':'OtherLocation');
      }else route(page);
    }}};
    if(specifier.endsWith('/AlertManager'))return load('src/ui/React/AlertManager.tsx');
    for(const name of ['InstalledAugmentations','PlayerMultipliers','SourceFilesElement'])
      if(specifier.endsWith('/'+(name==='SourceFilesElement'?'SourceFiles':name)))return {[name]:()=>null};
    if(specifier.endsWith('/WorldMap'))return {WorldMap:({onTravel})=>h(TravelPoint,{city:'Aevum',onTravel})};
    const dependency=resolve(path,'..',specifier);
    const resolved=existsSync(dependency)?dependency:existsSync(dependency+'.ts')?dependency+'.ts':dependency+'.tsx';
    assert(existsSync(resolved), path+' imports '+specifier);
    return load(resolved);
  },exports);return exports;
}
const locationEnums=load('src/Locations/Enums.ts'),workEnums=load('src/Work/Enums.ts'),{CrimeType}=load('src/Crime/Enums.ts');
const Crimes=Object.fromEntries(Object.values(CrimeType).map(type=>[type,{type,workName:type,tooltipText:type,
  successRate:()=>0.5,commit:()=>committedCrimes.push(type)}]));
const formats=load('src/ui/formatNumber.ts');formats.FormatsNeedToChange.emit();
const {Modal}=load('src/ui/React/Modal.tsx'),{PurchasableAugmentation}=load('src/Augmentation/ui/PurchasableAugmentations.tsx'),
  {AugmentationsRoot}=load('src/Augmentation/ui/AugmentationsRoot.tsx'),{TorButton}=load('src/Locations/ui/TorButton.tsx'),
  {RamButton}=load('src/Locations/ui/RamButton.tsx'),{TravelAgencyRoot}=load('src/Locations/ui/TravelAgencyRoot.tsx'),
  {LocationCity}=load('src/Locations/ui/City.tsx'),{SlumsLocation}=load('src/Locations/ui/SlumsLocation.tsx'),
  {SidebarAccordion}=load('src/Sidebar/ui/SidebarAccordion.tsx'),{AlertManager,AlertEvents}=load('src/ui/React/AlertManager.tsx');
alertEvents=AlertEvents;
const {ClassWork}=load('src/Work/ClassWork.tsx');
const sidebarSource=readFileSync(resolve(engine,'src/Sidebar/ui/SidebarRoot.tsx'),'utf8');
const sidebarGates=Function('Player','knowAboutBitverse',
  sidebarSource.slice(sidebarSource.indexOf('  const canOpenFactions ='),sidebarSource.indexOf('  const canOpenSleeves ='))+
  'return {canOpenFactions,canOpenAugmentations};');
function TravelPoint({city,onTravel}){return h('span',{onClick:()=>onTravel(city)},'A');}
function FactionView({faction}){
  const parent={faction,rep:faction.playerReputation,rerender,
    canPurchase:aug=>Player.canAfford(getAugCost(aug).moneyCost)&&faction.playerReputation>=1000&&aug.prereqs.every(n=>Player.hasAugmentation(n)),
    purchaseAugmentation:(aug,show)=>{if(drainOnPurchase)priceMultiplier*=10;if(Settings.SuppressBuyAugmentationConfirmation)purchaseAugmentation(faction,aug);else show(true);}};
  return h(React.Fragment,null,h(Typography,{variant:'h4'},'Faction Augmentations - '+faction.name),
    h(TextField,{value:'',onChange(){}}),...Object.values(Augmentations).map(aug=>h(PurchasableAugmentation,
      {key:aug.name,parent,augName:aug.name,owned:Player.hasAugmentation(aug.name)})));
}
function App(){
  const[page,setPage]=React.useState('Terminal'),[,update]=React.useState(0);
  rerender=()=>update(v=>v+1);route=page=>setTimeout(()=>setPage(page),150);
  const install=()=>{installCount++;alive=false;};
  const gates=sidebarGates(Player,()=>false);
  const groups={Hacking:['Terminal'],Character:['Stats',gates.canOpenFactions&&'Factions',gates.canOpenAugmentations&&'Augmentations'],World:['Travel','City']};
  return h(React.Fragment,null,...Object.entries(groups).map(([name,names])=>h(SidebarAccordion,{key:name,key_:name,page,clickPage:route,
    items:names.map(name=>name&&({key_:name,icon,count:name==='Augmentations'?Player.queuedAugmentations.length:0})),
    flash:null,icon,sidebarOpen:true,classes:{listitem:'listitem',active:'active'}})),h(AlertManager,{hidden:false}),
    page==='Terminal'?h('input',{id:'terminal-input'}):page==='Augmentations'?h(AugmentationsRoot,{installAugmentationsFn:install,exportGameFn(){}}):
    page==='Factions'?h('span',{className:'factions-joined'},h(Paper,null,h(Typography,{variant:'h6'},'CyberSec'),h(Button,{onClick:()=>route('Faction')},'Augments'))):
    page==='Faction'?h(FactionView,{faction}):page==='Travel'?h(TravelAgencyRoot):
    page==='City'?h(LocationCity):page==='Slums'?h(SlumsLocation):
    page==='Work'?h(Button,{onClick:()=>{Player.focus=false;route('Terminal');}},'Do something else simultaneously'):
    page==='Shop'?h(React.Fragment,null,h(TorButton,{rerender}),h(RamButton,{rerender})):null,
    h(Modal,{open:!!receipt,onClose:()=>{receipt='';rerender();}},receipt==='INVITE'?h(React.Fragment,null,h(Typography,{variant:'h4'},'You received a faction invitation.'),h(Button,{onClick:()=>{throw Error('Do not join through popup');}},'Join'),h(Button,{onClick:()=>{receipt='';rerender();}},'Decide later')):h(React.Fragment,null,h(Typography,null,receipt),h(Button,{onClick:()=>{throw Error('Do not accept an unrelated confirmation');}},'Confirm'))));
}
const ns={getPlayer:()=>({money:Player.money,city:Player.city,factions:Player.factions}),getResetInfo:()=>({ownedAugs:installed}),
  getServer:()=>({maxRam:homeRam}),hasTorRouter:()=>tor,sleep:ms=>new Promise(r=>setTimeout(r,ms)),tprint(){}};
let ui=createBn1UI(ns,document,()=>alive);
let previous=execFileSync('git',['show','0d6e7b3:bn1-ui.js'],{cwd:fileURLToPath(new URL('../../../',import.meta.url)),encoding:'utf8'});
for(const name of ['infiltration-ui','terminal-ui','bn1-policy'])
  previous=previous.replace(`'./${name}.js'`,JSON.stringify(new URL(`../../../${name}.js`,import.meta.url).href));
const {createBn1UI:oldUI}=await import('data:text/javascript;base64,'+Buffer.from(previous).toString('base64'));
const mug=async()=>{
  const before=committedCrimes.length;Player.focus=false;
  await ui.mug();assert.equal(visitedLocations.at(-1),locationEnums.LocationName.Slums);
  assert.deepEqual(committedCrimes.slice(before),[CrimeType.mug]);assert(Player.focus);
  await ns.sleep(200); // Let the game's Work navigation finish before starting another action.
};
for(const suppress of [false,true]){
  ReactDOM.unmountComponentAtNode(root);Player.queuedAugmentations=[];Player.money=10e9;Player.city='Sector-12';
  receipt='';alive=true;tor=false;homeRam=8;priceMultiplier=1;drainOnPurchase=false;
  Settings.SuppressBuyAugmentationConfirmation=suppress;Settings.SuppressTravelConfirmation=suppress;Settings.DisableASCIIArt=suppress;
  ReactDOM.render(h(App),root);await ns.sleep(50);
  await assert.rejects(oldUI(ns,document,()=>alive).mug(),/Location unavailable: Slums/);
  assert.equal(committedCrimes.length,suppress?2:0,'The old selector never reaches a crime');
  if(!suppress){
    assert(document.body.textContent.includes('[the slums]'),'Real ASCII map has its lowercase caption');
    assert(document.querySelector('span[aria-label="The Slums"]'),'Clickable map letter uses the full location name');
  }
  await mug(); // Sector-12 fresh-run bootstrap.
  await ui.travel('Aevum');assert.equal(Player.city,'Aevum');
  await mug(); // Already in Aevum, but short of betting money.
  assert(await ui.store('tor',()=>Player.money));assert(tor);
  assert(await ui.store('ram',()=>Player.money));assert.equal(homeRam,16);
  assert.deepEqual(await ui.queue(),[]);
  const snapshot=await ui.snapshot();assert.equal(snapshot.rows.length,3);
  const bitwire=snapshot.rows.find(r=>r.name==='BitWire');assert(bitwire.repMet);assert(bitwire.description.includes('hacking'));
  assert(snapshot.rows.find(r=>r.name==='Tier 2').missingPrereqs);
  assert.equal(planBn1Augmentations({...snapshot,installed:[NF],money:Player.money}).bundle[0].name,'BitWire');
  assert(await ui.buy(bitwire,()=>Player.money));assert.deepEqual(await ui.queue(),[{name:'BitWire',levels:1}]);
  let fresh=await ui.snapshot();assert(!fresh.rows.find(r=>r.name==='Tier 2').missingPrereqs);
  assert(await ui.buy(fresh.rows.find(r=>r.name===NF),()=>Player.money));
  assert.deepEqual(await ui.queue(),[{name:'BitWire',levels:1},{name:NF,levels:1}]);
  if(!suppress){
    fresh=await ui.snapshot();drainOnPurchase=true;
    await assert.rejects(ui.buy(fresh.rows.find(r=>r.name==='Tier 2'),()=>Player.money),/price\/budget changed/);
    drainOnPurchase=false;route('Terminal');await ns.sleep(300);
  }
  let verified=0;
  try{await ui.install(async()=>verified++);}catch(error){assert(!alive&&/stopped/.test(String(error)));}
  assert.equal(verified,suppress?1:2);assert(!alive);
}
assert.equal(installCount,2);
for(const city of Object.values(locationEnums.CityName).filter(city=>!['Sector-12','Aevum'].includes(city)))
  for(const listMode of [false,true]){
    ReactDOM.unmountComponentAtNode(root);alive=true;receipt='';Player.city=city;Settings.DisableASCIIArt=listMode;
    ReactDOM.render(h(App),root);await ns.sleep(50);await mug();
  }
assert.equal(committedCrimes.length,12,'One verified Mug per city in each layout');
ReactDOM.unmountComponentAtNode(root);alive=true;receipt='';ReactDOM.render(h(App),root);await ns.sleep(50);
receipt='INVITE';rerender();await ns.sleep(50);await ui.queue();assert.equal(receipt,'');await ns.sleep(300);
receipt='Unexpected decision';rerender();await ns.sleep(50);await assert.rejects(ui.queue(),/dialog needs your attention/);
receipt='';rerender();await ns.sleep(300);alive=false;await assert.rejects(ui.queue(),/stopped/);
ReactDOM.unmountComponentAtNode(root);alive=true;receipt='';Player.augmentations=[];installed.clear();Player.queuedAugmentations=[];
Player.factions=[];Player.factionInvitations=[];ui=createBn1UI(ns,document,()=>alive);
ReactDOM.render(h(App),root);await ns.sleep(50);
assert(![...document.querySelectorAll('[role="button"]')].some(e=>e.textContent==='Augmentations'));
assert.deepEqual(await ui.queue(),[],'Fresh locked Augmentations menu proves an empty queue');
await ui.joinInvitations(); // Factions is also locked before the first invitation.
Player.factions=['CyberSec'];rerender();await ns.sleep(50);
const firstSnapshot=await ui.snapshot();assert(firstSnapshot.rows.some(r=>r.name==='BitWire'));
await assert.rejects(oldUI(ns,document,()=>alive).queue(),/Augmentations sidebar menu/);
// The real alert queue has only an X for normal notices and adds OK for mandatory notices.
dialogBoxCreate('You are now in Aevum!');dialogBoxCreate('You have purchased a TOR router!');
await ns.sleep(50);assert.equal([...infiltrationModals(document)[0].querySelectorAll('button')].filter(b=>b.textContent==='OK').length,0);
await assert.rejects(oldUI(ns,document,()=>alive).queue(),/dialog needs your attention/);
await ui.check(true);assert.equal(infiltrationModals(document).length,0);
dialogBoxCreate('Mandatory informational notice',{canBeDismissedEasily:false});await ns.sleep(50);
assert([...infiltrationModals(document)[0].querySelectorAll('button')].some(b=>b.textContent==='OK'));
await ui.check();assert.equal(infiltrationModals(document).length,0);
// Distinct course results can round to identical visible text in the same alert container.
function courseReceipt(extraCost=0) {
  const course=new ClassWork({classType:workEnums.UniversityClassType.algorithms,
    location:locationEnums.LocationName.AevumSummitUniversity,singularity:false});
  course.cyclesWorked=150;course.earnings.money=-28992-extraCost;course.earnings.hackExp=241.6;
  course.finish(true);
}
courseReceipt();courseReceipt(0.0001);await ns.sleep(50);
const courseModal=infiltrationModals(document)[0],courseText=uiText(courseModal);
assert(courseText.startsWith('After taking an Algorithms course for 30 seconds'));
assert(courseText.includes('$28.992k'));assert(courseText.includes('241.600 hacking exp'));
await ui.check();assert.equal(infiltrationModals(document).length,0,'Close separate receipts even if their displayed text is identical');
// Retrying a repeated receipt must stop when the next queued alert needs a decision.
courseReceipt();courseReceipt(0.0002);
dialogBoxCreate(h(React.Fragment,null,h(Typography,null,'Unrelated queued decision'),
  h(Button,{onClick:()=>{throw Error('Must not accept the queued decision');}},'Confirm')));
await ns.sleep(50);await assert.rejects(ui.check(),/dialog needs your attention: Unrelated queued decision/);
assert(uiText(infiltrationModals(document)[0]).includes('Unrelated queued decision'));
click(infiltrationModals(document)[0].querySelector('button'));await ns.sleep(300); // Manual dismissal in the fixture.

// A collapsed Character group is expandable, not evidence of an empty purchase queue.
const character=[...document.querySelectorAll('[role="button"]')].find(e=>e.textContent==='Character');
click(character);await ns.sleep(300);
assert.deepEqual(await ui.queue(),[]);
const firstRow=(await ui.snapshot()).rows.find(r=>r.name==='BitWire');
assert(await ui.buy(firstRow,()=>Player.money));
assert.deepEqual(await ui.queue(),[{name:'BitWire',levels:1}],'First purchase reveals Augmentations');
click([...document.querySelectorAll('[role="button"]')].find(e=>e.textContent==='Character'));await ns.sleep(300);
assert.deepEqual(await ui.queue(),[{name:'BitWire',levels:1}],'Expand the menu and verify purchases');
dialogBoxCreate('RUNTIME ERROR: fixture failure');await ns.sleep(50);
await assert.rejects(ui.check(),/RUNTIME ERROR: fixture failure/);
assert.equal(infiltrationModals(document).length,1,'Keep runtime errors visible');
ReactDOM.unmountComponentAtNode(root);dom.window.close();
console.log('Official TSX + React/MUI: identical rounded ClassWork receipts and queued-decision protection; real queued X/OK alerts, locked/expanded augmentation menus and first-purchase visibility pass; old Slums failure reproduced in both layouts; real City -> The Slums -> Mug succeeds in all six cities/layouts; travel (ASCII/list and confirmations), TOR/RAM purchases, faction row requirements/descriptions/prerequisites, queued NF levels, price-race refusal, both install-confirmation settings, delayed navigation, popup deferral, unrelated dialogs, and cancellation pass.');
process.exit(0);
