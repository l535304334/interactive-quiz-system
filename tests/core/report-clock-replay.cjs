"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync(process.argv[2],"utf8");
const marker = '<script id="c1-active">';
const start = html.indexOf(marker) + marker.length;
const script = html.slice(start,html.indexOf("</script>",start));
const end = script.lastIndexOf("})();");
const context = vm.createContext({
    document:{querySelector:()=>({addEventListener(){}})}, addEventListener(){},
    TextEncoder, TextDecoder, File, structuredClone, crypto:require("node:crypto").webcrypto, console
});
const exportNames = "learningTime, emptyLearningLedger, learningCommand, evolveLearning, projectLearning";
vm.runInContext(script.slice(0,end)+"globalThis.learning={"+exportNames+"};\n"+script.slice(end),context);
const {learningTime,emptyLearningLedger,learningCommand,evolveLearning,projectLearning} = context.learning;
const zone = "Asia/Singapore";
const single = {sourceId:"source",source:"合成题源",questionId:"one",revisionId:"r-one",kind:"single",
    prompt:"第一题",options:["A","B"],optionLabels:{A:"对",B:"错"},answer:"A"};
const catalog = {timeZone:zone,questions:[single,{...single,questionId:"two",revisionId:"r-two"}]};
let id = 0;
function step(ledger,date,input) {
    const n = ++id;
    const indices = {commandId:"C-"+n,eventId:"E-"+n};
    const draft = typeof input === "string" ? {...indices,type:"practice",question:single,input} : {...indices,...input};
    const cmd = learningCommand(draft,"test-session");
    const time = learningTime(Date.parse(date),zone);
    return evolveLearning(catalog,ledger,cmd,{workspace:"TestOnly",epoch:1,sequence:n,time,requestHash:"synthetic"});
}
const d1="2026-11-13T00:30:00+08:00",d2="2026-11-14T00:30:00+08:00",d5="2026-11-17T00:30:00+08:00";
const ef = stats => stats.ef.toFixed(2);
function assertSrs(projection,expected) {
    const {repetition,interval,candidateDue,due,dueStatus} = projection.cards[0].srs;
    assert.deepEqual([ef(projection.cards[0].srs),repetition,interval,candidateDue,due,dueStatus],expected);
}
const scheduled="SCHEDULED";
let row=step(step(emptyLearningLedger(),d1,"B").ledger,d1,"A");
assert.equal(row.projection.stats.objective.join("/"),"1/2");
assertSrs(row.projection,["2.50",1,1,"2026-11-14","2026-11-14",scheduled]);
row=step(emptyLearningLedger(),d1,"A");
const snapshot=structuredClone(row.ledger);
row=step(row.ledger,d1,{type:"undo",target:row.ledger.events[0].eventId});
assert.equal(row.projection.activeCount,0);
assert.equal(row.ledger.highDay,"2026-11-13");
assertSrs(row.projection,["2.50",0,0,null,null,"UNSCHEDULED"]);
row=step(step(structuredClone(snapshot),d2,"A").ledger,d1,"B");
assert.equal(row.projection.stats.objective.join("/"),"2/3");
assert.equal(row.ledger.events.at(-1).dayKey,"2026-11-13");
assert.equal(row.ledger.events.at(-1).effectiveDayKey,"2026-11-14");
assert.equal(row.ledger.events.at(-1).clockFlags.join(","),"CLOCK_REGRESSION");
assertSrs(row.projection,["1.96",0,1,"2026-11-15","2026-11-15",scheduled]);
row=step(structuredClone(snapshot),d5,"A");
assertSrs(row.projection,["2.50",2,6,"2026-11-23","2026-11-23",scheduled]);
row=step(emptyLearningLedger(),"2026-11-13T23:59:59+08:00",{type:"exam",examId:"X-one",paper:[
    {question:single,input:"A",eventId:"E-exam"},
    {question:catalog.questions[1],input:null,eventId:null}
]});
assert.equal(row.ledger.events.length,1);
assert.equal(row.ledger.exams[0].grade.join("/"),"1/2");
assert.equal(row.ledger.exams[0].dayKey,"2026-11-13");
assert.equal(row.ledger.events[0].dayKey,"2026-11-13");
assert.equal(learningTime(Date.parse(d1),"America/Los_Angeles").dayKey,"2026-11-12");
const replay = projectLearning(catalog,structuredClone(snapshot));
assert.ok(Object.hasOwn(replay.byDay,"2026-11-13"));
assertSrs(replay,["2.50",1,1,"2026-11-14","2026-11-14",scheduled]);
const fallBefore = learningTime(Date.parse("2026-11-01T08:30:00Z"),"America/Los_Angeles");
const fallAfter = learningTime(Date.parse("2026-11-01T09:30:00Z"),"America/Los_Angeles");
assert.equal(fallBefore.dayKey,fallAfter.dayKey);
assert.notEqual(fallBefore.offset,fallAfter.offset);
row=step(step(structuredClone(snapshot),"2027-11-13T00:30:00+08:00","A").ledger,d2,"B");
assert.equal(row.ledger.events.at(-1).effectiveDayKey,"2027-11-13");
assert.equal(row.ledger.events.at(-1).clockFlags.join(","),"CLOCK_REGRESSION");
assertSrs(row.projection,["1.96",0,1,"2027-11-14","2027-11-14",scheduled]);
console.log(JSON.stringify({result:"PASS",scope:"internal pure kernel replay",sameDay:"last effective",undo:"reset",clockRegression:"1.96",gap:"six calendar days",examLogicalDay:"2026-11-13",timeZone:"workplace",dst:"repeated hour same day",farJump:"D09_OPTION_A_HIGH_WATER_LOCKED"}));
