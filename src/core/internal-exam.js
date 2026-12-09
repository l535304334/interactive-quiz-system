  function mountInternalExam(panel, port, lifecycle, refresh) {
    const node = id => panel.querySelector("#"+id);
    const pane = node("examPane");
    const bar = node("examBar");
    const root = node("examRoot");
    const setup = node("dlgExam");
    const confirm = node("examConfirm");
    const live = node("exam-live");
    const countdown = node("examCountdown");
    const history = node("exam-history");
    const menu = node("internal-open-exam");
    const startButton = setup.querySelector('[data-action="exam-start"]');
    const study = [...panel.querySelectorAll(":scope > .study-header, :scope > .study-shell")];
    const listener = {signal:lifecycle.signal};
    const pageSize = 20;
    const isActive = () => !lifecycle.signal.aborted;
    const title = {unknown:"不会",uncertain:"模糊",mastered:"掌握"};
    let shown = null;
    let exam = null;
    let timer = 0;
    let awaiting = "";
    let starting = false;

    function element(tag,text,classes) {
      const el = document.createElement(tag);
      if (classes) el.className = classes;
      if (text !== undefined) el.textContent = text;
      return el;
    }
    function button(text,action,value,classes = "btn btn-ghost") {
      const b = element("button",text,classes);
      b.type = "button";
      b.dataset.action = action;
      if (value !== undefined) b.dataset.value = value;
      return b;
    }
    const hasExpired = paper => paper.deadline !== null && performance.now() >= paper.deadline;
    function stopTimer() {
      if (timer) clearInterval(timer);
      timer = 0;
    }
    function showExamLayout(on) {
      pane.hidden = !on;
      for (const section of study) section.hidden = on;
    }
    function sourceName(q) {
      return (shown?.allSources ?? shown?.sources)?.find(source => source.id === q.sourceId)?.name ?? q.source;
    }
    function labelsFor(q) {
      if (q.kind === "judgment") return [["true","正确","对"],["false","错误","错"]];
      if (q.kind === "self") return Object.entries(title).map(([key,label])=>[key,label,""]);
      return q.options.map(id=>[id,q.optionLabels?.[id] ?? id,id]);
    }
    function answerText(q,value) {
      if (value === null || value === undefined) return "未答";
      const labels = new Map(labelsFor(q).map(([key,label])=>[key,label]));
      if (q.kind === "multiple" || q.kind === "single") return [].concat(value).join("、");
      return labels.get(String(value));
    }
    function optionKeys(value) { return value === null || value === undefined ? [] : [].concat(value).map(String); }
    function card(q,index) {
      const article = element("article",undefined,"card exam-card");
      article.id = "examCard"+index;
      const given = exam.answers.get(index);
      const givenKeys = optionKeys(given);
      const solution = optionKeys(q.answer);
      const tags = element("header",undefined,"q-tags");
      tags.append(element("span","第 "+(index+1)+" 题",exam.answers.has(index)?"tag tag-done":"tag"),
        element("span",sourceName(q),"tag tag-src"),element("span","#"+q.questionId,"tag"));
      const options = element("div",undefined,"q-options");
      for (const [value,label,key] of labelsFor(q)) {
        const picked = givenKeys.includes(value);
        let css = "option";
        let suffix = "";
        if (exam.grade && q.kind !== "self") {
          if (solution.includes(value)) { css += " is-correct"; suffix = " ✓"; }
          else if (picked) { css += " is-wrong"; suffix = " ✕"; }
        } else if (picked) css += " is-selected";
        const row = exam.grade ? element("div",undefined,css) : button("", "exam-pick",value,css);
        if (!exam.grade) {
          row.dataset.index = index;
          row.disabled = exam.saving || !!exam.pending || exam.conflict || hasExpired(exam);
          row.setAttribute("aria-pressed",String(picked));
        }
        if (key) row.append(element("span",key,"option-key"));
        row.append(element("span",label + suffix,"option-text"));
        options.append(row);
      }
      article.append(tags,element("p",q.prompt,"exam-q"));
      if (q.picture) {
        const image=element("img",undefined,"internal-question-picture");
        paintInternalPicture(image,shown?.media?.find(asset=>asset.id===q.picture.id),"试题图片");
        article.append(image);
      }
      article.append(options);
      return article;
    }
    function resultCard(grade) {
      const [correct,total] = grade.grade;
      const wrong = grade.rows.map((row,i)=>({row,i})).filter(({row})=>row.score?.kind==="objective" && row.score.correct===false);
      const section = element("section",undefined,"card exam-result");
      const score = element("div",undefined,"exam-score");
      if (total) {
        score.append(element("b",String(correct)),document.createTextNode(" / "+total),
          element("span","正确率 "+Math.round(correct/total*100)+"%","exam-pct"));
      } else score.append(element("span","本场无客观评分","exam-pct"));
      const stats = element("div",undefined,"exam-stats");
      stats.append(element("span","答对 "+correct,"stat-ok"),element("span","答错 "+wrong.length,"stat-err"),
        element("span","未答 "+grade.unanswered,"stat-mut"));
      if (grade.rows.some(row=>row.question.kind==="self"))
        stats.append(element("span","待自评 "+grade.pendingSelf,"stat-mut"));
      section.append(element("h3","考试结果"),score,stats);
      if (wrong.length) {
        const list = element("ul",undefined,"exam-wrong-list");
        for (const {row,i} of wrong) list.append(element("li","第 "+(i+1)+" 题　"+row.question.prompt+
          "　你选 "+answerText(row.question,row.score.input)+" · 正确 "+answerText(row.question,row.question.answer)));
        section.append(element("h4","错题列表"),list);
      }
      const actions = element("div",undefined,"btn-row");
      actions.append(button("再来一次","exam-retry",undefined,"btn btn-primary"),button("返回刷题","exam-exit"));
      section.append(actions);
      return section;
    }
    function render() {
      if (!exam) return;
      const pages = Math.ceil(exam.questions.length/pageSize);
      const first = exam.page*pageSize;
      const ratio = Math.round(exam.answers.size/exam.questions.length*100);
      const progress = element("div",undefined,"exam-progress card");
      const info = element("div","第 "+(exam.page+1)+" / "+pages+" 页 · 共 "+exam.questions.length+" 题","exam-progress-info");
      info.append(element("span",exam.grade?"已交卷":"已答 "+exam.answers.size+" 题 · "+ratio+"%",exam.grade?"tag tag-done":"muted"));
      const track = element("div",undefined,"pg-track");
      const fill = element("div",undefined,"pg-fill");
      fill.style.width = ratio+"%";
      track.append(fill);
      progress.append(info,track);
      const items = exam.questions.slice(first,first+pageSize).map((q,i)=>card(q,first+i));
      const pager = element("nav",undefined,"page-nav");
      pager.setAttribute("aria-label","考试分页");
      const prev = button("上一页","exam-page",exam.page-1,"page-btn");
      const next = button("下一页","exam-page",exam.page+1,"page-btn");
      prev.disabled = exam.page === 0;
      next.disabled = exam.page+1 === pages;
      pager.append(prev,element("span",(exam.page+1)+" / "+pages,"page-info"),next);
      const barSubmit = bar.querySelector('[data-action="exam-submit"]');
      barSubmit.hidden = !!exam.grade;
      barSubmit.disabled = exam.saving || exam.conflict;
      barSubmit.textContent = exam.pending ? "核实交卷" : "交卷";
      if (exam.grade) root.replaceChildren(progress,...items,pager,resultCard(exam.grade));
      else {
        const actions = element("div",undefined,"exam-submit");
        const submit = button(barSubmit.textContent,"exam-submit",undefined,"btn btn-primary");
        submit.disabled = barSubmit.disabled;
        actions.append(submit);
        root.replaceChildren(progress,...items,pager,actions);
      }
    }
    function timerTick() {
      if (!exam?.deadline) return;
      const seconds = Math.max(0,Math.ceil((exam.deadline-performance.now())/1000));
      countdown.textContent = seconds ? "剩余 "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0") : "已到时";
      if (!seconds) {
        stopTimer();
        if (exam.saving || exam.pending) render();
        else void submit();
      }
    }
    function startPaper(questions,base,minutes) {
      exam = {questions,base,minutes,examId:"E-"+crypto.randomUUID(),answers:new Map(),page:0,
        deadline:minutes ? performance.now()+minutes*60000 : null,saving:false,conflict:false,pending:null,grade:null};
      if (setup.open) setup.close();
      live.textContent = countdown.textContent = "";
      showExamLayout(true);
      render();
      stopTimer();
      if (exam.deadline) {
        timer = setInterval(timerTick,250);
        timerTick();
      }
      bar.querySelector('[data-action="exam-submit"]').focus();
      window.scrollTo(0,0);
    }
    function openSetup(message = "") {
      if (!isActive() || setup.open) return;
      const sources = shown?.sources ?? [];
      const wrong = shown?.cards.filter(card=>card.wrong).length ?? 0;
      replaceInternalSourceOptions(node("examSource"),sources,[["all","全部题目"],["__wrong__","错题本（"+wrong+" 题）"]]);
      const exams = shown?.exams ?? [];
      history.replaceChildren(...[...exams].reverse().map(grade=>{
        const [correct,total]=grade.grade;
        const text="考试记录 · "+grade.dayKey+" · "+(total ? correct+"/"+total : "本场无客观评分");
        return button(text,"exam-history",grade.examId);
      }));
      history.hidden = exams.length === 0;
      node("exam-setup-status").textContent = message;
      setup.showModal();
    }
    async function begin() {
      if (starting || startButton.disabled) return;
      starting = true;
      startButton.disabled = true;
      try {
        const data = await port.view();
        if (!isActive() || !setup.open) return;
        if (data.state !== "READY") { node("exam-setup-status").textContent = "工作区尚未就绪。"; return; }
        const count = Number(node("examCount").value);
        const minutes = Number(node("examTotalLimit").value);
        if (![10,20,30,50,100].includes(count) || !Number.isInteger(minutes) || minutes<0 || minutes>300) {
          node("exam-setup-status").textContent = "请选择题量，并输入 0–300 的整数分钟。";
          return;
        }
        const source = node("examSource").value;
        const wrong = new Set(data.cards.filter(card=>card.wrong).map(card=>card.key));
        const pool = data.questions.filter(q=>source==="all" || (source==="__wrong__" ? wrong.has(questionKey(q)) : source===q.sourceId));
        const questions = buildExamPaper(pool,count);
        if (!questions.length) { node("exam-setup-status").textContent = "当前题源没有题目可组卷。"; return; }
        shown=data;
        startPaper(questions,data.control,minutes);
      } catch {
        if (isActive()) node("exam-setup-status").textContent = "未能读取题库，请刷新工作区后再试。";
      } finally {
        starting = false;
        startButton.disabled = false;
      }
    }
    function leave() {
      stopTimer();
      exam = null;
      countdown.textContent = live.textContent = "";
      root.replaceChildren();
      showExamLayout(false);
      menu.focus();
      refresh();
    }
    function ask(action) {
      if (!exam || confirm.open) return;
      awaiting = action;
      node("exam-confirm-title").textContent = action==="submit"?"确认交卷":"退出考试";
      node("exam-confirm-text").textContent = action==="submit"
        ? "已答 "+exam.answers.size+" / "+exam.questions.length+" 题。交卷后保存成绩。"
        : "退出后将放弃本场未提交的作答。";
      node("exam-confirm-submit").textContent = action==="submit"?"交卷":"放弃草稿";
      confirm.showModal();
    }
    function newRequest() {
      return {command:{commandId:"X-"+crypto.randomUUID(),type:"exam",examId:exam.examId,
        paper:exam.questions.map((q,i)=>({question:q,input:exam.answers.get(i) ?? null,
          eventId:exam.answers.has(i)? "E-"+crypto.randomUUID():null}))},
        base:exam.base,observedAt:Date.now()};
    }
    async function submit() {
      if (!isActive() || !exam || exam.grade || exam.saving || exam.conflict) return;
      if (confirm.open) confirm.close();
      const current = exam;
      const retry = !!current.pending;
      current.pending ??= newRequest();
      current.saving = true;
      live.textContent = retry ? "正在核对交卷结果…" : "正在交卷…";
      render();
      try {
        const {command,base,observedAt} = current.pending;
        let saved = retry ? await port.findExam(command) : await port.saveExam(command,base,observedAt);
        if (retry && saved.state==="NOT_COMMITTED" && ["NO_RECEIPT","RETRY_SAME_COMMAND"].includes(saved.code))
          saved = await port.saveExam(command,base,observedAt);
        if (!isActive() || exam!==current) return;
        if (saved.state==="SUCCESS") {
          const grade = saved.exams?.find(row=>row.examId===command.examId && row.commandId===command.commandId);
          if (!grade) { live.textContent = "交卷记录暂时无法确认。请核实交卷结果。"; return; }
          stopTimer();
          current.grade = grade;
          current.pending = null;
          live.textContent = "试卷已交卷，成绩已保存。";
          countdown.textContent = "";
          return;
        }
        if (saved.state==="CONFLICT" || ["PAPER_CHANGED","QUESTION_CHANGED","EXAM_ALREADY_SUBMITTED","BASE_ADVANCED"].includes(saved.code)) {
          current.pending = null;
          current.conflict = true;
          stopTimer();
          live.textContent = "题库或进度已变化。本场未保存，已保留本次草稿。退出后可按更新后的题库重新组卷。";
        } else if (saved.state==="FAILED" && saved.code!=="DEFINITE_ABORT") {
          current.pending = null;
          const message = saved.code==="INTERNAL_SAMPLE_LIMIT"
            ? "已到内部版支持的备份容量，草稿已保留。"
            : "交卷失败，草稿已保留。";
          live.textContent = hasExpired(current) ? "考试已到时，答案已锁定。" + message : message;
        } else {
          live.textContent = "交卷结果待核对。请点击「核实交卷」。";
        }
      } catch {
        if (isActive() && exam===current) live.textContent = "交卷结果待核对。请点击「核实交卷」。";
      } finally {
        if (isActive() && exam===current) {
          current.saving = false;
          render();
          if (current.grade) root.querySelector(".exam-result")?.scrollIntoView({block:"nearest"});
        }
      }
    }
    function readHistory(id) {
      const grade = shown?.exams.find(row=>row.examId===id);
      if (!grade) return;
      exam = {questions:grade.rows.map(row=>row.question),grade,page:0,minutes:0,
        answers:new Map(grade.rows.flatMap((row,i)=>row.score?[[i,row.score.input]]:[]))};
      setup.close();
      showExamLayout(true);
      render();
    }
    async function retake() {
      if (!exam?.grade) return;
      const current = exam;
      const data = await port.view();
      if (!isActive() || exam!==current || data.state!=="READY") return;
      const ids = new Map(data.questions.map(q=>[questionKey(q),q]));
      const old = current.questions.map(q=>ids.get(questionKey(q)));
      if (old.every(Boolean)) startPaper(buildExamPaper(old,old.length),data.control,current.minutes);
      else { leave(); shown=data; openSetup("题目已有新修订，请从当前题库重新组卷。"); }
    }
    function pick(control) {
      if (exam.grade || exam.saving || exam.pending || exam.conflict || hasExpired(exam)) return;
      const index=Number(control.dataset.index);
      const q=exam.questions[index];
      const value=control.dataset.value;
      if (!q || !labelsFor(q).some(([key])=>key===value)) return;
      if (q.kind==="multiple") {
        const selected=new Set(exam.answers.get(index));
        if (!selected.delete(value)) selected.add(value);
        if (selected.size) exam.answers.set(index,[...selected].sort());
        else exam.answers.delete(index);
      } else exam.answers.set(index,value);
      render();
      node("examCard"+index)?.querySelector('[data-value="'+value+'"]')?.focus({preventScroll:true});
    }
    menu.addEventListener("click",()=>openSetup(),listener);
    setup.addEventListener("click",event=>{
      const target=event.target.closest("button[data-action]");
      if (!target) return;
      if (target.dataset.action==="exam-start") void begin();
      if (target.dataset.action==="close-dialog") setup.close();
      if (target.dataset.action==="exam-history") readHistory(target.dataset.value);
    },listener);
    pane.addEventListener("click",event=>{
      const target=event.target.closest("button[data-action]");
      if (!target || !exam) return;
      switch(target.dataset.action){
        case "exam-page": {
          const page = Number(target.dataset.value);
          if (!Number.isInteger(page) || page<0 || page>=Math.ceil(exam.questions.length/pageSize)) return;
          exam.page=page;
          render();
          window.scrollTo(0,0);
          break;
        }
        case "exam-pick": pick(target); break;
        case "exam-submit": if (exam.pending) void submit(); else ask("submit"); break;
        case "exam-exit":
          if (exam.saving || exam.pending) live.textContent = "请先核实交卷结果。";
          else if (exam.grade) leave();
          else ask("discard");
          break;
        case "exam-retry": void retake(); break;
      }
    },listener);
    node("exam-confirm-cancel").addEventListener("click",()=>confirm.close(),listener);
    node("exam-confirm-submit").addEventListener("click",()=>{
      confirm.close();
      if (awaiting==="submit") void submit();
      else leave();
    },listener);
    lifecycle.signal.addEventListener("abort",()=>{
      stopTimer();
      if (setup.open) setup.close();
      if (confirm.open) confirm.close();
      root.replaceChildren();
      history.replaceChildren();
      exam=shown=null;
      showExamLayout(false);
      live.textContent=countdown.textContent="";
    },{once:true});
    return {update(data,enabled){
      shown=data;
      menu.disabled=!enabled || !(data?.questions.length || data?.exams.length);
    }};
  }
