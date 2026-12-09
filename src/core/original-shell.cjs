"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function restoreOriginalShell(html) {
    const rewrite=(from,to)=>{
        if(html.split(from).length!==2) throw Error("Original shell anchor: "+from.slice(0,100));
        html=html.replace(from,()=>to);
    };
    function block(from,to) {
        const start=html.indexOf(from),end=html.indexOf(to,start+from.length);
        if(start<0 || end<0)throw Error("Original shell block: "+from);
        return html.slice(start,end+to.length);
    }
    const sprite=block('<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">','</svg>');
    const header=block('  <header class="study-header">','</header>');
    const oldFilters=block('    <section class="study-card study-filters"','</section>');
    const progress=block('          <div class="study-progress">','</progress>');
    rewrite(oldFilters,'    <input id="practice-search" type="search" hidden maxlength="100">');
    rewrite(progress,'');
    rewrite(header,sprite+'\n'+asset("original-header.html"));
    rewrite('    <header class="study-intro">\n      <h1>普通练习</h1>','    <header class="study-intro study-sr-only">');
    rewrite('<dl class="study-metrics"','<dl class="study-metrics study-sr-only"');
    rewrite('<select id="practice-picker"','<div class="original-jump"><span id="practice-position" class="study-sr-only"></span><label for="original-jump">第</label><input id="original-jump" aria-label="跳转到第几题" type="number" min="1" inputmode="numeric"><span>/ <b id="original-jump-total">0</b> 题</span><select id="practice-picker" hidden');
    rewrite('aria-label="跳转到题目" disabled></select>','aria-label="跳转到题目" disabled></select></div>');
    rewrite('              <button class="study-quiet" data-practice="undo"','              <button class="study-quiet" id="original-redo" type="button" hidden>重做此题</button>\n              <button class="study-quiet" data-practice="undo"');
    rewrite('      <aside class="study-sidebar"','      '+asset("original-browse.html")+'\n      <aside class="study-sidebar"');
    rewrite('</main>\n<script id="c1-active">',asset("original-footer.html")+'\n</main>\n<script id="c1-active">');
    const cssEnd=html.indexOf("</style>");
    if(cssEnd<0) throw Error("Missing active CSS");
    html=html.slice(0,cssEnd)+asset("original-shell.css")+"\n"+html.slice(cssEnd);
    rewrite('  let mountedPractice;',asset("original-shell.js")+'\n\n  let mountedPractice;');
    rewrite('    const examTools = mountInternalExam','    const shell = mountOriginalShell(panel,lifecycle,{picker,choices,form,feedback,submit,undo,reset(){ displayQuestion(current); clearFeedback(); renderState(state); },jump:jumpToQuestion,refreshFilters:()=>shell.toggleOrder(onFiltersChanged)});\n    const examTools = mountInternalExam');
    rewrite('    const reportTools = mountInternalReport(panel,lifecycle,key=>{','    const reportTools = mountInternalReport(panel,lifecycle,jumpToQuestion);\n    function jumpToQuestion(key,keepFilters = false) {\n      shell.leaveBrowse();');
    rewrite('      presentation.resetFilters();','      if (!keepFilters) presentation.resetFilters();');
    rewrite('      prompt.focus();\n    });','      prompt.focus();\n    }');
    rewrite('visibleQuestions = presentation.filtered(data);','visibleQuestions = shell.shuffle(presentation.filtered(data));');
    rewrite('      reportTools.update(shown,editable);','      reportTools.update(shown,editable);\n      shell.render(shown,current,editable,visibleQuestions);');
    rewrite('      if (submit.disabled || !current) return;','      if (submit.disabled || !current || shell.answerLocked()) return;');
    rewrite('      renderState(next,message);','      if (next === "FAILED" && submitting) shell.retryAnswer(current);\n      renderState(next,message);');
    rewrite('      node.append(field, document.createTextNode(label));','      const badge = document.createElement("span");\n      badge.className = "original-answer-key";\n      badge.setAttribute("aria-hidden","true");\n      badge.textContent = /^[A-H]$/.test(value) ? value : "";\n      badge.hidden = !badge.textContent;\n      node.append(field,badge,document.createTextNode(label));');
    const changedListener='      clearFeedback();\n    },listener);\n    picker.addEventListener("change"';
    rewrite(changedListener,'      shell.changeAnswer(current);\n    },listener);\n    picker.addEventListener("change"');
    rewrite('      return "SAVED";\n    }\n\n    async function resolvePending()', '      shell.showGrade(event,current);\n      return "SAVED";\n    }\n\n    async function resolvePending()');
    rewrite('":scope > .study-header, :scope > .study-shell"', '":scope > .study-header, :scope > .study-shell, :scope > .study-footer"');
    return html;
}
module.exports={restoreOriginalShell};

