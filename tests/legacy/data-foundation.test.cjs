const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const privateHtmlPath = path.join(__dirname, '../../[题库]交互式刷题页面.html');
if (!fs.existsSync(privateHtmlPath)) {
  test('legacy private single-HTML baseline skipped when private HTML is absent', { skip: 'Private HTML is excluded from public repository' }, () => {});
  return;
}
const html = fs.readFileSync(privateHtmlPath, 'utf8');
const scripts = [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
const synthetic = [{id:0,source:'Synthetic',question:'Which is one?',options:['One','Two'],answer:'A',answerText:'One',qnum:'1',subnum:''}];
function setup() {
  const store = new Map();
  let denied = false, writes = 0;
  const ctx = vm.createContext({console, ALL_QUESTIONS:synthetic.map(q=>({...q})), navigator:{}, window:{matchMedia:()=>({matches:false,addEventListener(){}})}, setTimeout:()=>1, clearTimeout(){}, localStorage:{
    getItem:k=>store.get(k)??null, removeItem:k=>store.delete(k),
    setItem(k,v){if(denied)throw new Error('synthetic denied');writes++;store.set(k,v);}
  }});
  const app = scripts[2];
  vm.runInContext(app.slice(app.indexOf("'use strict';"),app.lastIndexOf("\nwindow.addEventListener('error'")),ctx);
  const run=s=>vm.runInContext(s,ctx);
  run('showToast = () => {};');
  return {run,store,deny:v=>{denied=v;},writes:()=>writes};
}
function check(name, expression) { test(name,()=>assert.equal(setup().run(expression),true)); }
test('all three scripts parse',()=>{assert.equal(scripts.length,3);scripts.forEach(s=>new vm.Script(s));});
check('SM2 first correct omitted', "sm2Next(null,true,'2026-11-13')===null");
check('SM2 wrong tomorrow', "sm2Next(null,false,'2026-11-13').next==='2026-11-14'");
check('SM2 1 then 6', "(()=>{const a=sm2Next(null,false,'2026-11-13');const b=sm2Next(a,true,'2026-11-14');return b.interval===1&&sm2Next(b,true,'2026-11-15').interval===6})()");
check('exam correct wrong unanswered', "(()=>{const s=scoreExam([{answer:'A'},{answer:'B'},{answer:'C'}],{0:'A',1:'A'});return s.correct===1&&s.wrong===1&&s.unanswered===1&&s.pct===33})()");
check('paper capped, source unchanged', "(()=>{const p=[1,2,3];return buildExamPaper(p,9,()=>0).length===3&&p.join()==='1,2,3'})()");
check('filter intersection', "applyFilterPipeline([{id:1},{id:2}],{source:'all',wrongMode:true,favMode:true,wrongSet:new Set([1,2]),favSet:new Set([2]),doneSet:new Set(),wrongCountMap:{},srsMap:{}}).list[0].id===2");
check('orphan cleanup', "(()=>{const b=pruneOrphanProgress({questions:[{id:1}],wrong:new Set([2]),done:new Set([1,2]),fav:new Set(),wrongCount:{2:1},srs:{2:{}}});return b.done.size===1&&!b.wrong.size&&!Object.keys(b.srs).length})()");
check('reject out of range answer', "validateQuestionInput({question:'Synthetic',options:['One','Two'],answer:'I'})!==null");
check('reject nonstring options', "validateQuestionInput({question:'Synthetic',options:[null,{}],answer:'A'})!==null");
check('reject unsupported question type', "validateQuestionInput({type:'multiple',question:'Synthetic',options:['One','Two'],answer:'A'})!==null");
check('empty bank survives restart', "lsSet('questions',[]);lsSet('sources',[]);loadAll();state.questions.length===0&&state.sources.length===0");
check('backup includes critical learning state', "(()=>{const b=buildSnapshotData(true);return b.schemaVersion===1&&'dailyHistory' in b&&'streakDays' in b&&'lastStudyDate' in b&&'theme' in b&&'alarm' in b})()");
check('merge same backup never adds counts', "(()=>{const c={...currentBundle(),questions:ALL_QUESTIONS,wrongCount:{0:2}};const d={wrongCount:{0:2}};return mergeImport(mergeImport(c,d).bundle,d).bundle.wrongCount[0]===2})()");
test('invalid backup rejected before applying',()=>{const h=setup();assert.throws(()=>h.run('normalizeImportPayload({questions:[null]})'));});
test('duplicate IDs rejected',()=>{const h=setup();assert.throws(()=>h.run('normalizeImportPayload({questions:[ALL_QUESTIONS[0],ALL_QUESTIONS[0]]})'));});
test('same ID different content rejected',()=>{const h=setup();assert.throws(()=>h.run("mergeImport({...currentBundle(),questions:ALL_QUESTIONS},{questions:[{...ALL_QUESTIONS[0],question:'Changed'}]})"));});
test('future backup rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload({schemaVersion:99})'));});
test('negative count rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload({wrongCount:{0:-1}})'));});
test('invalid SRS rejected',()=>{assert.throws(()=>setup().run("normalizeImportPayload({srs:{0:{ef:0,interval:1,rep:0,next:'bad',last:'bad'}}})"));});
test('write failure throws and leaves committed value',()=>{const h=setup();h.run('lsSet("questions",[])');const old=[...h.store];h.deny(true);assert.throws(()=>h.run('lsSet("questions",ALL_QUESTIONS)'));assert.deepEqual([...h.store],old);assert.equal(h.run('lsGet("questions",null).length'),0);});
test('transaction failure rolls back memory and storage',()=>{const h=setup();h.run('lsSet("questions",[]);loadAll()');const old=[...h.store];h.deny(true);assert.throws(()=>h.run('dataTransaction(()=>{state.questions=ALL_QUESTIONS.slice();saveQuestions();})'));assert.equal(h.run('state.questions.length'),0);assert.deepEqual([...h.store],old);});
test('transaction uses one storage commit',()=>{const h=setup();const before=h.writes();h.run('dataTransaction(()=>{lsSet("done",[0]);lsSet("wrong",[0]);lsSet("wrongCount",{0:2});})');assert.equal(h.writes()-before,1);});
test('corrupt stored document does not fall back to school bank',()=>{const h=setup();h.store.set('tiku_data_v1','{broken');assert.throws(()=>h.run('openDataStore()'));assert.equal(h.store.get('tiku_data_v1'),'{broken');});
check('raw JSON gets stable IDs on repeated import', "(()=>{const raw=[{question:'New synthetic',options:['Yes','No'],answer:' a '}];const a=normalizeImportPayload(raw);applyBundle(mergeImport(currentBundle(),a).bundle);const b=normalizeImportPayload(raw);return a.questions[0].id===b.questions[0].id&&Number.isSafeInteger(a.questions[0].id)})()");
check('overwrite new questions cannot inherit old progress', "(()=>{const c={...currentBundle(),questions:ALL_QUESTIONS,wrong:new Set([0]),done:new Set([0]),wrongCount:{0:3}};const b=overwriteImport(c,{questions:ALL_QUESTIONS}).bundle;return !b.wrong.size&&!b.done.size&&!Object.keys(b.wrongCount).length})()");
check('full backup round trip preserves learning state', "(()=>{applyBundle(overwriteImport(currentBundle(),{questions:ALL_QUESTIONS,wrong:[0],done:[0],fav:[0],wrongCount:{0:3},srs:{0:{ef:2.5,interval:6,rep:2,next:'2026-11-19',last:'2026-11-13'}},dailyHistory:{'2026-11-13':{done:3,correct:2,wrong:1}},studySec:300,todayStudySec:60,dailyGoal:0,dailyCount:1,dailyDate:new Date().toDateString(),streakDays:4,lastStudyDate:'2026-11-13',theme:'dark',keyboardMode:true,shuffleMode:true,alarm:{enabled:true,minutes:5,loop:true,nextAt:123456789}}).bundle);const a=JSON.stringify(buildSnapshotData(true));applyBundle(overwriteImport(currentBundle(),{questions:[],sources:[]}).bundle);applyBundle(overwriteImport(currentBundle(),normalizeImportPayload(JSON.parse(a))).bundle);return JSON.stringify(buildSnapshotData(true))===a})()");
check('history merge repeated is idempotent', "(()=>{const c={...defaultLearningData(),dailyHistory:{'2026-11-13':{done:2,correct:1,wrong:1}}};const d={dailyHistory:{'2026-11-13':{done:3,correct:2,wrong:1}}};return JSON.stringify(mergeLearningData(mergeLearningData(c,d),d))===JSON.stringify(mergeLearningData(c,d))})()");
test('future local schema blocked',()=>{const h=setup();h.store.set('tiku_data_v1',JSON.stringify({schemaVersion:2,revision:1,values:{}}));assert.throws(()=>h.run('openDataStore()'),/不兼容/);});
test('prototype keys rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload(JSON.parse(\'{"__proto__":{"polluted":true}}\'))'),/不允许/);});
test('orphan references rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload({questions:ALL_QUESTIONS,done:[44]})'),/非法题目引用/);});
test('complete v1 backup cannot omit history',()=>{assert.throws(()=>setup().run('(()=>{const d=buildSnapshotData(true);delete d.dailyHistory;return normalizeImportPayload(d)})()'),/缺少字段/);});
test('invalid history rejected',()=>{assert.throws(()=>setup().run("normalizeImportPayload({dailyHistory:{'2026-11-13':{done:1,correct:1,wrong:1}}})"),/统计格式/);});
test('revision conflict does not overwrite external data',()=>{const h=setup();h.run('lsSet("questions",[])');h.store.set('tiku_data_v1','external synthetic change');assert.throws(()=>h.run('lsSet("wrong",[])'),/其他窗口/);assert.equal(h.store.get('tiku_data_v1'),'external synthetic change');});
test('restore failure leaves all fields unchanged',()=>{const h=setup();h.run('applyBundle(overwriteImport(currentBundle(),{questions:ALL_QUESTIONS,wrongCount:{0:2}}).bundle)');const before=h.run('JSON.stringify(buildSnapshotData(true))');h.deny(true);assert.throws(()=>h.run('applyBundle(overwriteImport(currentBundle(),{questions:[],studySec:900}).bundle)'));assert.equal(h.run('JSON.stringify(buildSnapshotData(true))'),before);});
test('failed snapshot does not update index or timestamp',()=>{const h=setup();h.run('applyBundle(overwriteImport(currentBundle(),{questions:ALL_QUESTIONS}).bundle)');h.deny(true);assert.equal(h.run('saveSnapshot(buildSnapshotData())'),false);assert.equal(h.run('lsGet("snapIndex",[]).length'),0);assert.equal(h.run('lastBackupTs()'),null);});
check('snapshot IDs unique and capped at ten', "(()=>{applyBundle(overwriteImport(currentBundle(),{questions:ALL_QUESTIONS}).bundle);for(let i=0;i<12;i++)saveSnapshot(buildSnapshotData());const ids=lsGet('snapIndex',[]);return ids.length===10&&new Set(ids).size===10&&getSnapshotList().length===10})()");
test('snapshot from different bank rejected',()=>{assert.throws(()=>setup().run("normalizeImportPayload({kind:'progress',schemaVersion:1,bankFingerprint:'different'})"),/题库已变化/);});
test('declined legacy migration leaves legacy unchanged',async()=>{const h=setup();h.store.set('tiku_v8_questions',JSON.stringify(synthetic));h.run('showConfirm=async()=>false');assert.equal(await h.run('prepareLegacyMigration()'),false);assert.equal(h.store.has('tiku_data_v1'),false);assert.equal(h.store.get('tiku_v8_questions'),JSON.stringify(synthetic));});
test('confirmed legacy migration copies without changing old keys',async()=>{const h=setup();h.store.set('tiku_v8_questions',JSON.stringify(synthetic));h.store.set('tiku_v8_wrongCount','{"0":2}');h.run('showConfirm=async()=>true');assert.equal(await h.run('prepareLegacyMigration()'),true);assert.equal(h.run('state.wrongCountMap[0]'),2);assert.equal(h.store.get('tiku_v8_wrongCount'),'{"0":2}');assert.equal(h.run('state.questions[0].id'),0);});
test('invalid legacy migration leaves both stores untouched',async()=>{const h=setup();h.store.set('tiku_v8_questions','[null]');h.run('showConfirm=async()=>true');await assert.rejects(h.run('prepareLegacyMigration()'),/题目第/);assert.equal(h.store.has('tiku_data_v1'),false);assert.equal(h.store.get('tiku_v8_questions'),'[null]');});
test.todo('P1: source accuracy is still based on wrong-set membership, not attempt history');
test('empty unrelated JSON rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload({unrelated:true})'),/不包含/);});
test('reserved category rejected',()=>{assert.throws(()=>setup().run('normalizeImportPayload({sources:["all"]})'),/sources/);});
test('versioned payload must declare kind',()=>{assert.throws(()=>setup().run('normalizeImportPayload({schemaVersion:1,questions:[]})'),/kind/);});
test('corrupt local fields do not get replaced by defaults',()=>{const h=setup();const raw=JSON.stringify({schemaVersion:1,revision:1,values:{questions:[],done:'bad'}});h.store.set('tiku_data_v1',raw);assert.throws(()=>h.run('loadAll()'),/done/);assert.equal(h.store.get('tiku_data_v1'),raw);});
test('failed exam submission remains unsubmitted and does not count attempts',()=>{const h=setup();h.run('applyBundle(overwriteImport(currentBundle(),{questions:ALL_QUESTIONS}).bundle);exam.active=true;exam.questions=ALL_QUESTIONS;exam.answers={0:"B"}');h.deny(true);assert.throws(()=>h.run('submitExam()'));assert.equal(h.run('exam.submitted'),false);assert.equal(h.run('state.doneSet.size'),0);assert.equal(h.run('Object.keys(state.wrongCountMap).length'),0);});
check('reload repairs cursor above existing IDs', "lsSet('questions',[{...ALL_QUESTIONS[0],id:1000042}]);lsSet('nextCustomId',0);loadAll();nextCustomId()===1000043");
test('exhausted ID cursor fails explicitly',()=>{const h=setup();assert.throws(()=>h.run('state.nextCustomId=Number.MAX_SAFE_INTEGER;nextCustomId()'),/游标无效/);});
