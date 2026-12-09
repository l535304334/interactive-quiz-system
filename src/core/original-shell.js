function mountOriginalShell(panel,lifecycle,controls) {
    const get = id => panel.querySelector("#"+id);
    const {picker,choices,form,feedback,submit,undo,reset,jump} = controls;
    const order = get("original-order"), keyButton = get("original-keys"), browseButton = get("original-browse");
    const content = get("practice-content"), list = get("original-browse-list"), more = get("original-more");
    const search = get("original-search"), query = get("original-search-input"), results = get("original-search-results");
    const guide = get("original-guide"), redo = get("original-redo"), jumpField = get("original-jump");
    const listener = {signal:lifecycle.signal};
    const pageSize = 20;
    let data = null, visible = [], editable = false, graded = false, pendingJump = 0;
    let keyboard = false, browsing = false, random = false, ranks = new Map(), page = 0;
    const questions = value=>new Set(value.map(questionKey));
    const normalize = value=>String(value).normalize("NFKC").toLowerCase();
    function cancelJump() { clearTimeout(pendingJump); pendingJump = 0; }
    function modal() { return !!panel.querySelector("dialog[open]") || !get("examPane").hidden; }
    function text(tag,value) { const el = document.createElement(tag); el.textContent = value; return el; }
    function action(title,click) {
      const button = text("button",title);
      button.className = "study-quiet";
      button.type = "button";
      button.addEventListener("click",click,listener);
      return button;
    }
    function leaveBrowse() { browsing = false; page = 0; }
    function browse() {
      list.hidden = !browsing || !visible.length;
      browseButton.setAttribute("aria-pressed",String(browsing));
      if (list.hidden) { list.replaceChildren(); return; }
      content.hidden = true;
      const pages = Math.ceil(visible.length/pageSize);
      page = Math.min(page,pages-1);
      const cards = visible.slice(page*pageSize,(page+1)*pageSize).map(q=>{
        const card = document.createElement("article");
        const labels = q.kind==="judgment" ? (q.answer ? "正确" : "错误") :
          [].concat(q.answer ?? []).map(id=>id+" · "+q.optionLabels[id]).join("；");
        card.append(text("h3",q.prompt),text("p",labels ? "正确答案 · "+labels : "可回到练习自评"));
        card.append(action("练习此题",()=>jump(questionKey(q),true)));
        return card;
      });
      const pager = document.createElement("nav");
      pager.className = "study-question-nav";
      pager.setAttribute("aria-label","浏览分页");
      const previous = action("上一页",()=>{page--;browse();list.scrollIntoView({block:"start"});});
      const next = action("下一页",()=>{page++;browse();list.scrollIntoView({block:"start"});});
      previous.disabled = page===0;
      next.disabled = page+1===pages;
      pager.append(previous,text("span",(page+1)+" / "+pages),next);
      list.replaceChildren(...cards,pager);
    }
    function searchResults() {
      const needle = normalize(query.value.trim());
      const tokens = needle.split(/\s+/);
      const names = new Map(internalSourceLabels(data?.sources ?? []));
      const matches = !needle ? [] : (data?.questions ?? []).filter(q=>{
        if (needle.startsWith("#")) return normalize(q.questionId) === needle.slice(1);
        const answer = q.kind==="judgment" ? (q.answer ? "正确" : "错误") : q.answer;
        const hay = normalize([q.prompt,names.get(q.sourceId),...Object.values(q.optionLabels),answer].join(" "));
        return tokens.every(part=>hay.includes(part));
      });
      get("original-search-count").textContent = !needle ? "输入关键词开始搜索。" :
        "找到 "+matches.length+" 道题"+(matches.length>50 ? "，先显示前 50 道。" : "。");
      results.replaceChildren(...matches.slice(0,50).map(q=>action(names.get(q.sourceId)+" · "+q.prompt,()=>{
        search.close();
        jump(questionKey(q));
      })));
    }
    function showSearch() {
      if (!data || search.open || modal()) return;
      searchResults();
      search.showModal();
      query.focus();
    }
    function keys() {
      keyboard = !keyboard;
      keyButton.setAttribute("aria-pressed",String(keyboard));
      get("original-keys-help").hidden = !keyboard;
    }
    function toggleOrder(onChange) {
      random = !random;
      ranks.clear();
      order.setAttribute("aria-pressed",String(random));
      order.querySelector("span").textContent = random ? "随机" : "顺序";
      onChange();
    }
    order.addEventListener("click",()=>controls.refreshFilters(),listener);
    keyButton.addEventListener("click",keys,listener);
    browseButton.addEventListener("click",()=>{
      if (!editable) return;
      cancelJump();
      browsing = !browsing;
      content.hidden = !picker.options.length;
      browse();
      if (!browsing) content.querySelector("[data-practice-question]").scrollIntoView({block:"nearest"});
    },listener);
    redo.addEventListener("click",()=>{if(editable && graded){cancelJump();graded=false;reset();}},listener);
    get("original-report-shortcut").addEventListener("click",()=>get("internal-open-report").click(),listener);
    jumpField.addEventListener("change",()=>{
      const at = jumpField.valueAsNumber;
      if (!editable || !Number.isInteger(at) || at < 1 || at > picker.options.length) {
        jumpField.value = picker.selectedIndex+1;
        return;
      }
      picker.selectedIndex = at-1;
      picker.dispatchEvent(new Event("change",{bubbles:true}));
    },listener);
    query.addEventListener("input",searchResults,listener);
    for (const button of panel.querySelectorAll("[data-open-search]")) button.addEventListener("click",showSearch,listener);
    for (const button of panel.querySelectorAll("[data-open-guide]")) button.addEventListener("click",()=>{if(!modal()) guide.showModal();},listener);
    for (const dialog of [search,guide]) dialog.querySelector("[data-shell-close]").addEventListener("click",()=>dialog.close(),listener);
    panel.addEventListener("click",event=>{
      if (event.target.closest(".original-menu button") || !more.contains(event.target)) more.open = false;
    },listener);
    choices.addEventListener("click",event=>{
      if (graded && event.target.closest("label")) event.preventDefault();
    },listener);
    picker.addEventListener("change",()=>{cancelJump();graded=false;},listener);
    document.addEventListener("keydown",event=>{
      if (event.defaultPrevented || panel.hidden || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (!get("examPane").hidden && key === "escape" && !panel.querySelector("dialog[open]")) {
        event.preventDefault();
        panel.querySelector('#examBar [data-action="exam-exit"]').click();
        return;
      }
      if (modal() || event.target.closest?.("input:not([name=practice-answer]),select,textarea,[contenteditable]")) return;
      if (key==="escape") { more.open=false; return; }
      if (event.ctrlKey || event.metaKey) {
        if (key==="z" && !event.shiftKey && !event.altKey && !undo.disabled) { event.preventDefault();undo.click(); }
        return;
      }
      if (event.altKey || event.repeat) return;
      if (key===" " && event.target.closest?.("button,summary")) return;
      if (keyboard && editable && !graded && !browsing) {
        const index = /^[a-h]$/.test(key) ? key.charCodeAt(0)-97 : /^[1-8]$/.test(key) ? Number(key)-1 : -1;
        const option = index>=0 && choices.querySelectorAll("input")[index];
        if (option) { event.preventDefault();option.click();return; }
      }
      const ids = {"arrowleft":"practice-prev","arrowright":"practice-next"," ":"practice-next",
        "backspace":"original-redo",w:"practice-filter-wrong",f:"internal-favorite",b:"original-browse",
        e:"internal-open-exam",r:"internal-open-report",k:"original-keys"};
      const selectors = {"/":"#original-bottom [data-open-search]",m:"#original-bottom [data-open-study]",h:".original-menu [data-open-guide]"};
      const shortcut=key==="?" ? selectors.h : selectors[key];
      const button = shortcut ? panel.querySelector(shortcut) : (ids[key] && get(ids[key]));
      if (button) { event.preventDefault();button.click();return; }

    },listener);
    lifecycle.signal.addEventListener("abort",()=>{
      cancelJump();
      if(search.open) search.close();
      if(guide.open) guide.close();
      list.replaceChildren();
      results.replaceChildren();
      query.value = "";
      get("original-search-count").textContent = "";
      data = null;
      visible = [];
      ranks.clear();
    },{once:true});
    return {
      shuffle(rows) {
        if (!random) return rows;
        for (const key of questions(rows)) if(!ranks.has(key)) ranks.set(key,Math.random());
        return [...rows].sort((a,b)=>ranks.get(questionKey(a))-ranks.get(questionKey(b)));
      },
      toggleOrder,
      leaveBrowse,
      answerLocked:()=>graded,
      retryAnswer(question) {
        if (["single","judgment"].includes(question?.kind))
          for (const input of choices.querySelectorAll("input:checked")) input.checked = false;
      },
      changeAnswer(question) {
        if (!graded && !submit.disabled && ["single","judgment"].includes(question?.kind)) form.requestSubmit(submit);
      },
      showGrade(event,question) {
        if (event.type!=="answer" || !question || questionKey(event)!==questionKey(question)) return;
        graded = true;
        if (event.score.kind==="objective" && !event.score.correct) {
          const solution = [].concat(question.answer).map(String);
          for(const input of choices.querySelectorAll("input"))
            if(solution.includes(input.value)) input.parentElement.dataset.answerResult = "solution";
        }
        cancelJump();
        if (event.score.kind==="objective" && event.score.correct && ["single","judgment"].includes(question.kind)) {
          const key = questionKey(question);
          pendingJump = setTimeout(()=>{
            if (!lifecycle.signal.aborted && !modal() && !browsing && editable &&
                feedback.dataset.result==="correct" && visible[picker.selectedIndex] &&
                questionKey(visible[picker.selectedIndex])===key) get("practice-next").click();
          },800);
        }
      },
      render(snapshot,current,canEdit,filtered) {
        data = snapshot; visible = filtered; editable = canEdit;
        if (graded && !feedback.textContent) graded = false;
        redo.hidden = !graded;
        submit.hidden = !!current && ["single","judgment"].includes(current.kind);
        submit.disabled ||= graded;
        jumpField.disabled = !editable || !filtered.length;
        jumpField.value = filtered.length ? picker.selectedIndex+1 : "";
        jumpField.max = filtered.length;
        get("original-jump-total").textContent = filtered.length;
        get("original-report-shortcut").disabled = !editable;
        order.disabled = !editable || !snapshot?.questions.length;
        browseButton.disabled = !editable || !snapshot?.questions.length;
        for (const button of panel.querySelectorAll("[data-open-search]")) button.disabled = !editable;
        browse();
      }
    };
  }

