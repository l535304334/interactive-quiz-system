"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function updatePresentation(html) {
    const edit=(from,to)=>{
        if (html.split(from).length!==2) throw Error("Unexpected practice presentation anchor: "+from.slice(0,90));
        html=html.replace(from,()=>to);
    };
    const styleStart=html.indexOf("<style>");
    const styleEnd=html.indexOf("</style>",styleStart);
    if(styleStart<0||styleEnd<0)throw Error("Missing original active style");
    edit(html.slice(styleStart,styleEnd+8),"<style>\n"+asset("practice-ui.css")+"\n</style>");
    const start=html.indexOf('<main id="practice-panel" hidden>');
    const end=html.indexOf('<script id="c1-active">',start);
    if(start<0||end<0)throw Error("Missing active practice panel");
    edit(html.slice(start,end),asset("practice-ui.html")+"\n");
    edit("  let mountedPractice;",asset("practice-ui.js")+"\n\n  let mountedPractice;");
    edit('    const dataTools = mountInternalData(panel,port,lifecycle,{',
        '    const presentation = mountPracticePresentation(panel,lifecycle,picker,onFiltersChanged);\n    const dataTools = mountInternalData(panel,port,lifecycle,{');
    edit('      else dataTools.state(shown,current,editable);',
        '      else dataTools.state(shown,current,editable);\n      presentation.render(shown,current,editable,visibleQuestions);');
    edit('prompt.textContent = current ? current.prompt + " · 修订 " + current.revisionId : "暂无题目。";',
        'prompt.textContent = current ? current.prompt : "";');
    edit('      feedback.textContent = event.type === "undo" ? "已撤销最近一步。" :',
        '      feedback.dataset.result = event.score?.kind === "objective" ? (event.score.correct ? "correct" : "incorrect") : "";\n      if (feedback.dataset.result && current && questionKey(current) === questionKey(event)) {\n        const submitted = [].concat(event.score.input).map(String);\n        for (const input of choices.querySelectorAll("input"))\n          if (submitted.includes(input.value)) input.parentElement.dataset.answerResult = feedback.dataset.result;\n      }\n      feedback.textContent = event.type === "undo" ? "已撤销最近一步。" :');
    edit('    picker.addEventListener("change",() => {',
        '    choices.addEventListener("change",() => {\n      for (const option of choices.querySelectorAll("[data-answer-result]")) delete option.dataset.answerResult;\n      feedback.textContent = "";\n    },listener);\n    picker.addEventListener("change",() => {');
    edit("    let refreshing = false;","    let refreshing = false;\n    let visibleQuestions = [];\n    let pickerItems = [];\n    function onFiltersChanged() {\n      if (!shown || !active() || busy || refreshing || pending) return;\n      feedback.textContent = \"\";\n      displayRoot(shown);\n      renderState(state);\n    }");
    edit("      shown = current = pending = null;","      shown = current = pending = null;\n      visibleQuestions = [];\n      pickerItems = [];");
    edit(`      picker.replaceChildren();
      for (const [index,q] of data.questions.entries()) {
        const item = document.createElement("option");
        item.textContent = q.prompt;
        item.value = String(index);
        item.selected = questionKey(q) === previous;
        picker.append(item);
      }`,`      visibleQuestions = presentation.filtered(data);
      const sameList = pickerItems.length === visibleQuestions.length &&
        visibleQuestions.every((q, i) => pickerItems[i].key === questionKey(q) && pickerItems[i].prompt === q.prompt);
      if (sameList) {
        const sel = visibleQuestions.findIndex(q => questionKey(q) === previous);
        picker.selectedIndex = sel >= 0 ? sel : (visibleQuestions.length ? 0 : -1);
      } else {
        const frag = document.createDocumentFragment();
        pickerItems = new Array(visibleQuestions.length);
        let sel = -1;
        for (const [index,q] of visibleQuestions.entries()) {
          const key = questionKey(q);
          pickerItems[index] = {key, prompt:q.prompt};
          const item = document.createElement("option");
          item.textContent = q.prompt;
          item.value = String(index);
          if (key === previous) { item.selected = true; sel = index; }
          frag.append(item);
        }
        picker.replaceChildren(frag);
        picker.selectedIndex = sel >= 0 ? sel : (visibleQuestions.length ? 0 : -1);
      }`);
    edit("displayQuestion(data.questions[picker.selectedIndex]);","displayQuestion(visibleQuestions[picker.selectedIndex]);");
    edit("displayQuestion(shown.questions[picker.selectedIndex]);","displayQuestion(visibleQuestions[picker.selectedIndex]);");
    edit('    const picker = panel.querySelector("select");','    const picker = panel.querySelector("#practice-picker");');
    edit('    const feedback = panel.querySelector("[data-practice-feedback]");', '    const feedback = panel.querySelector("[data-practice-feedback]");\n    const resultNotice = panel.querySelector("#practice-result-notice");');
    const bodyStart=html.indexOf("  function mountPractice(port, lifecycle, clock) {");
    const bodyEnd=html.indexOf("  function readWorkspace(",bodyStart);
    if(bodyStart<0 || bodyEnd<0) throw Error("Missing practice code region");
    const changed=html.slice(bodyStart,bodyEnd).replaceAll('feedback.textContent = "";','clearFeedback();')
        .replace('    function clearPractice() {','    function clearFeedback() { feedback.textContent = ""; delete feedback.dataset.result; resultNotice.textContent = ""; }\n\n    function clearPractice() {');
    html=html.slice(0,bodyStart)+changed.replace('      return "SAVED";',"      if (event.type !== \"undo\" && (!current || questionKey(current) !== questionKey(event))) {\n        const answerText = feedback.textContent;\n        clearFeedback();\n        resultNotice.textContent = event.score?.correct === true ? \"刚才那道题已答对，并移出错题列表。\" : answerText;\n      }\n      return \"SAVED\";")+html.slice(bodyEnd);
    return html;
}
module.exports = {updatePresentation};
