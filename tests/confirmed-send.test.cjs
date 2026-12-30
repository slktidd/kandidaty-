'use strict';
// Regression tests against production inline JS with isolated synthetic storage and DOM.
// Run: node tests/confirmed-send.test.cjs
const fs = require('node:fs');
const path = require('node:path');

function init(html, seed={}) {
  let store = {...seed}; let els = {}; let copied=[]; let now=1800000000000;
  class Elem {
    constructor(id){this.id=id;this.value='';this.handlers={};this.dataset={};this.style={};this.options=[];this.classList={add(){},remove(){},toggle(){}};this._html='';this.href='#';}
    set innerHTML(x){this._html=x;if(this.id==='vSelect'){this.options=Array.from(x.matchAll(/<option value="([^"]+)"/g),m=>({value:m[1],textContent:''}));this.value=this.options[0]?.value||'';}}
    get innerHTML(){return this._html;}
    addEventListener(k,h){this.handlers[k]=h}
    fire(k='click'){if(!this.handlers[k]) throw Error('Control has no handler: '+this.id+' '+k);let prevented=false;this.handlers[k]({preventDefault(){prevented=true}});return prevented;}
    querySelectorAll(){return []}
    getAttribute(x){return this[x]}
    select(){} scrollIntoView(){}
  }
  const document={getElementById(id){return els[id] ||= new Elem(id);},execCommand(){return true}};
  const localStorage={getItem(k){return store[k]??null},setItem(k,v){store[k]=v}};
  const navigator={clipboard:{writeText(t){copied.push(t);return Promise.resolve()}},userAgent:'test'};
  const window={scrollTo(){}};
  const location={protocol:'https:'};
  const addEventListener=()=>{};const setTimeout=()=>{};
  const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1].replace(/\}\s*$/, 'return {get cands(){return cands}, get curId(){return curId},get step(){return step},setCandidate,act,summary,renderList, get vacs(){return vacs}};}');
  const api=Function('document','localStorage','navigator','window','location','addEventListener','setTimeout',script)(document,localStorage,navigator,window,location,addEventListener,setTimeout);
  return {api,els,store,copied,fill(name,phone,vac='v1'){els.cName.value=name;els.cName.fire('input');els.cPhone.value=phone;els.cPhone.fire('input');els.vSelect.value=vac;els.vSelect.fire('change');},click(id){return document.getElementById(id).fire()},stats(){return els.stats.innerHTML},list(){return els.list.innerHTML}};
}
const VAC=[{id:'v1',name:'Тест A',fmt:'',inc:'',place:''},{id:'v2',name:'Тест B',fmt:'',inc:'',place:''}];
const seed={mg_vacs:JSON.stringify(VAC)};
function check(cond,msg){if(!cond) throw Error(msg);}
function test(html){
 const runs=[];
 const one=(name,fn)=>{try{fn();runs.push({name,pass:true})}catch(e){runs.push({name,pass:false,error:e.message})}};
 one('copy is not confirmation',()=>{const t=init(html,seed);t.fill('Тест','+70000000001');t.click('btnCopy');check(t.api.cands.length===0,'copy changed candidates');check(t.stats().includes('<b>0</b><span>написали'),'written count nonzero')});
 one('opening WhatsApp is not confirmation',()=>{const t=init(html,seed);t.fill('Тест','+70000000001');t.click('btnWa');check(t.api.cands.length===0,'WA open changed candidates');});
 one('manual confirmation increments only once per card',()=>{const t=init(html,seed);t.fill('Тест','+70000000001');t.click('btnSent');t.click('btnSent');check(t.api.cands.length===1,'duplicate card');check(t.stats().includes('<b>1</b><span>написали'),'written count wrong');check(t.api.cands[0].confirmedSteps.length===1,'same step counted twice');});
 one('phone and vacancy produce separate cards',()=>{const t=init(html,seed);t.fill('Тест','+70000000001','v1');t.click('btnSent');t.els.vSelect.value='v2';t.els.vSelect.fire('change');t.click('btnSent');check(t.api.cands.length===2,'merged vacancies');check(new Set(t.api.cands.map(x=>x.id)).size===2,'duplicate ids');check(t.api.cands.every(c=>c.vacId),'missing vacancy');check(t.api.cands.map(c=>c.vacId).sort().join(',')==='v1,v2','incorrect vacancies');check(t.list().includes('Тест A')&&t.list().includes('Тест B'),'vacancy labels missing');});
 one('old data retained but excluded from confirmed stats',()=>{const old={id:'legacy',name:'Старый тест',phone:'70000000001',vacId:'v1',step:3,createdAt:1,lastSentAt:2,repliedAt:3,result:'warm',reminders:2};const t=init(html,{...seed,mg_cands:JSON.stringify([old])});check(t.api.cands.length===1&&JSON.stringify(t.api.cands[0])===JSON.stringify(old),'legacy altered on load');check(t.stats().includes('<b>0</b><span>написали'),'legacy counted as verified');check(t.api.summary().includes('Без подтверждения: 1'),'legacy omitted from summary');t.fill('Старый тест','+70000000001');t.click('btnSent');check(t.api.cands.length===1,'legacy duplicate');check(t.api.cands[0].step===3&&t.api.cands[0].repliedAt===3&&t.api.cands[0].result==='warm','legacy data destroyed');check(t.api.cands[0].confirmedSteps.length===1,'legacy steps counted as confirmed');});
 one('manual reply on confirmed card counted correctly',()=>{const t=init(html,seed);t.fill('Тест','+70000000001');t.click('btnSent');t.api.act('next',t.api.cands[0].id);check(t.api.summary().includes('Написали: 1')&&t.api.summary().includes('Ответили: 1 (100%)'),'reply stats incorrect');});
 one('vacancy-wise report and reload preserve cards',()=>{const t=init(html,seed);t.fill('Тест','+70000000001','v1');t.click('btnSent');t.fill('Тест','+70000000001','v2');t.click('btnSent');const reload=init(html,t.store);check(reload.api.cands.length===2,'records not persisted');check(reload.api.summary().includes('Тест A: написали 1, ответили 0')&&reload.api.summary().includes('Тест B: написали 1, ответили 0'),'vacancy report missing');});
 one('phone normalization does not duplicate same vacancy',()=>{const t=init(html,seed);t.fill('Тест','87000000001');t.click('btnSent');t.fill('Тест','+7 700 000 00 01');t.click('btnSent');check(t.api.cands.length===1,'normalized phone duplicate');});
 one('blank identity never creates a card',()=>{const t=init(html,seed);t.click('btnSent');check(t.api.cands.length===0,'empty candidate created');});
 one('same reminder marked twice in a row counted once',()=>{const t=init(html,seed);t.fill('Тест','+70000000001');t.click('btnSent');t.api.act('remind',t.api.cands[0].id);t.click('btnSent');t.click('btnSent');check(t.api.cands[0].confirmedReminders===1,'duplicate reminder');});
 one('legacy list of 1000 records is not truncated',()=>{const old=Array.from({length:1000},(_,i)=>({id:'legacy'+i,name:'Тест '+i,phone:'',vacId:'v1',step:1,createdAt:1,lastSentAt:1,repliedAt:0,result:'',reminders:0}));const t=init(html,{...seed,mg_cands:JSON.stringify(old)});t.fill('Новый тест','+70000000001');t.click('btnSent');check(JSON.parse(t.store.mg_cands).length===1001,'legacy records truncated');});
 return runs;
}

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const runs = test(html);
for (const r of runs) console.log(r.pass ? 'PASS '+r.name : 'FAIL '+r.name+': '+r.error);
console.log(runs.filter(r=>r.pass).length+'/'+runs.length+' passed');
if (runs.some(r=>!r.pass)) process.exitCode=1;
