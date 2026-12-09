"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function activateRoutine(html) {
    const edit=(from,to)=>{
        if(html.split(from).length!==2) throw Error("Routine anchor: "+from.slice(0,100));
        html=html.replace(from,()=>to);
    };
    const template = html.indexOf('<template id="c1-inactive-workspace">');
    function dialog(id) {
        const match = new RegExp('<dialog [^>]*id="'+id+'"[^>]*>').exec(html.slice(template));
        if (template < 0 || !match) throw Error("Original dialog missing: "+id);
        const from = template+match.index;
        const end = html.indexOf("</dialog>",from);
        if (end<0) throw Error("Original dialog closing tag missing: "+id);
        return html.slice(from,end+9);
    }
    const goal=dialog("dlgGoal")
        .replace('min="10"','min="0"')
        .replace('</div>\n  <div class="dlg-actions">','<p id="original-goal-status" role="status"></p></div>\n  <div class="dlg-actions">');
    const timer=dialog("dlgTimer")
        .replace('id="alarmHours"','id="alarmHours" aria-label="闹钟小时"')
        .replace('id="alarmMinutes"','id="alarmMinutes" aria-label="闹钟分钟"');
    edit('</main>\n<script id="c1-active">',goal+'\n'+timer+'\n'+dialog("dlgEnc")+'\n</main>\n<script id="c1-active">');
    const style=html.indexOf("</style>");
    if(style<0)throw Error("Routine stylesheet anchor missing");
    html=html.slice(0,style)+asset("original-routine.css")+"\n"+html.slice(style);
    const dark=/@media \(prefers-color-scheme:dark\) \{\s*:root \{([^}]+)\}\s*\}/.exec(html);
    if(!dark)throw Error("Existing dark palette missing");
    edit(dark[0],':root[data-study-theme="dark"] {color-scheme:dark;'+dark[1]+"}\n"+
      ':root[data-study-theme="light"] {color-scheme:light}\n'+dark[0].replace(":root {",':root:not([data-study-theme="light"]) {'));
    edit('  let mountedPractice;',asset("original-routine-data.js")+'\n'+asset("original-routine.js")+'\n\n  let mountedPractice;');
    edit('    return learning.ledger.exams.length ? 3 : (learning.catalog.version ?? 1);',
        '    return Object.hasOwn(learning,"settings") ? 4 : learning.ledger.exams.length ? 3 : (learning.catalog.version ?? 1);');
    edit('!exactInternalFields(learning,"catalog,favorites,ledger,projection,version")','!learning || !validInternalLearningShape(learning)');
    edit('doc.version===1 && Array.isArray(doc.catalog.questions)','doc.version===1 && validInternalLearningShape(doc) && Array.isArray(doc.catalog.questions)');
    edit('    async function toggleInternalFavorite(key) {', `    async function saveRoutineSettings(settings,expected) {
      if (!validRoutineSettings(settings)) storageError("INVALID_SETTINGS");
      const {snapshot,learning,receipts}=await internalData();
      if (!equalStorage(tuple(snapshot.control),tuple(expected))) storageError("SETTINGS_CONFLICT");
      if (!equalStorage(settings,learning.settings ?? defaultRoutineSettings))
        await writeInternalLearning(internalPublicApi,snapshot,{...learning,settings},receipts);
    }

    async function toggleInternalFavorite(key) {`);
    edit('        previewBank:previewInternalBank,','        saveRoutineSettings,previewBank:previewInternalBank,');
    edit('timeZone:catalog.timeZone,history:ledger.events,','timeZone:catalog.timeZone,settings:shown.learning.settings ?? defaultRoutineSettings,history:ledger.events,');
    edit('    const shell = mountOriginalShell',`    const routine = mountOriginalRoutine(panel,lifecycle,async (settings,expected)=> {
      if (!active() || busy || refreshing || pending) return "BUSY";
      let failure = null;
      await perform(async()=>{
        try { await port.saveRoutineSettings(settings,expected); }
        catch (error) { failure = error.message; }
        const refreshed = await refreshRoot(true);
        if (refreshed !== "READY" && !failure) failure = refreshed;
        return refreshed;
      });
      return failure;
    });
    const shell = mountOriginalShell`);
    edit('    async function refreshRoot() {','    async function refreshRoot(keepDraft = false) {');
    edit('      if (data.state === "READY") displayRoot(data);', `      if (data.state === "READY") {
        const key = keepDraft && current ? questionKey(current) : null;
        const selected = key && new Map([...choices.querySelectorAll("input")].map(field=>[
          field.value,{checked:field.checked,grade:field.parentElement.dataset.answerResult}
        ]));
        displayRoot(data);
        if (key && current && questionKey(current) === key) {
          for (const field of choices.querySelectorAll("input")) {
            const saved = selected.get(field.value);
            if (!saved) continue;
            field.checked = saved.checked;
            if (saved.grade) field.parentElement.dataset.answerResult = saved.grade;
          }
        } else if (keepDraft) clearFeedback();
      }`);
    edit('      shell.render(shown,current,editable,visibleQuestions);',
      '      shell.render(shown,current,editable,visibleQuestions);\n      routine.update(shown,editable);');
    edit('      shell.showGrade(event,current);','      shell.showGrade(event,current);\n      routine.answered(event);');
    edit('m:"#original-bottom [data-open-study]",h:',
      'm:"#original-bottom [data-open-study]",g:"#goalStrip",t:"#hdrTimer",h:');
    return html;
}
module.exports={activateRoutine};

