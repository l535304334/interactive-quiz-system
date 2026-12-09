  function mountPracticePresentation(panel, lifecycle, picker, onFilter) {
    const byId = id => panel.querySelector("#" + id);
    const question = byId("practice-content");
    const empty = byId("practice-empty");
    const tools = byId("internal-bank-tools");
    const previous = byId("practice-prev");
    const next = byId("practice-next");
    const position = byId("practice-position");
    const completion = byId("practice-completion");
    const progress = byId("practice-progress");
    const kind = byId("practice-kind");
    const source = byId("practice-source");
    const report = panel.querySelector("table");
    const reportEmpty = byId("practice-report-empty");
    const metrics = Object.fromEntries([...panel.querySelectorAll("[data-metric]")].map(cell => [cell.dataset.metric,cell]));
    const typeLabels = {single:"单选题",multiple:"多选题",judgment:"判断题",self:"自评题"};
    const listener = {signal:lifecycle.signal};

    const sourceFilter = byId("practice-source-filter");
    const search = byId("practice-search");
    const wrong = byId("practice-filter-wrong");
    const favorite = byId("practice-filter-favorite");
    const threshold = byId("original-wrong-count");
    threshold?.addEventListener("change",onFilter,listener);
    const noResults = byId("practice-no-results");
    const historic = byId("practice-history-total");
    const self = byId("practice-self-total");
    let wrongOnly = false, favoriteOnly = false;
    sourceFilter.value = search.value = "";

    sourceFilter.addEventListener("change",onFilter,listener);
    search.addEventListener("input",onFilter,listener);
    wrong.addEventListener("click",() => { wrongOnly = !wrongOnly; onFilter(); },listener);
    favorite.addEventListener("click",() => { favoriteOnly = !favoriteOnly; onFilter(); },listener);
    function resetFilters() {
      sourceFilter.value = search.value = "";
      wrongOnly = favoriteOnly = false;
      if (threshold) threshold.value = "1";
    }
    byId("practice-clear-filters").addEventListener("click",() => {
      resetFilters();
      onFilter();
    },listener);

    function filtered(shown) {
      replaceInternalSourceOptions(sourceFilter,shown.sources,[["","全部题源"]]);
      const wrongKeys = new Set(shown.cards.filter(card => card.wrong && card.wrongCount >= Number(threshold?.value ?? 1)).map(card => card.key));
      const favorites = new Set(shown.favorites);
      const names = new Map(shown.sources.map(row => [row.id,row.name]));
      const normalize = term => term.normalize("NFKC").toLowerCase();
      const tokens = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
      return shown.questions.filter(q => {
        if (sourceFilter.value && sourceFilter.value !== q.sourceId) return false;
        const key = questionKey(q);
        if ((wrongOnly && !wrongKeys.has(key)) || (favoriteOnly && !favorites.has(key))) return false;
        if (!tokens.length) return true;
        const text = normalize([q.prompt,names.get(q.sourceId),...Object.values(q.optionLabels ?? {})].join(" "));
        return tokens.every(token => text.includes(token));
      });
    }

    const dataButtons=panel.querySelectorAll("[data-open-study]");
    const footerData=panel.querySelector("#original-bottom [data-open-study]") ?? dataButtons[0];
    const closeData=panel.querySelector("[data-close-study]");
    function closeStudyTools() {
      tools.open=false;
      footerData.focus({preventScroll:true});
    }
    for (const button of dataButtons) {
      button.setAttribute("aria-controls",tools.id);
      button.setAttribute("aria-expanded",String(tools.open));
      button.addEventListener("click",()=>{
        if (tools.open && !button.hasAttribute("data-keep-study-open")) {
          closeStudyTools();
          return;
        }
        tools.open=true;
        tools.querySelector("summary").focus({preventScroll:true});
        tools.scrollIntoView({block:"nearest"});
      },listener);
    }
    tools.addEventListener("toggle",()=>{
      for (const button of dataButtons) button.setAttribute("aria-expanded",String(tools.open));
    },listener);
    closeData.addEventListener("click",closeStudyTools,listener);
    function step(delta) {
      const index = picker.selectedIndex + delta;
      if (picker.disabled || index < 0 || index >= picker.options.length) return;
      picker.selectedIndex = index;
      picker.dispatchEvent(new Event("change",{bubbles:true}));
    }
    previous.addEventListener("click",() => step(-1),listener);
    next.addEventListener("click",() => step(1),listener);

    function render(shown,current,editable,visible) {
      const total = visible.length;
      const fullCount = shown?.questions.length ?? 0;
      const complete = new Set(shown?.cards.filter(card => card.complete).map(card => card.key) ?? []);
      const done = visible.filter(q => complete.has(questionKey(q))).length;
      const filtersEnabled = editable && fullCount > 0;
      for (const field of [sourceFilter,search,wrong,favorite,byId("practice-clear-filters")]) field.disabled = !filtersEnabled;
      if (threshold) { threshold.disabled = !filtersEnabled; threshold.parentElement.hidden = !wrongOnly; }
      wrong.setAttribute("aria-pressed",String(wrongOnly));
      favorite.setAttribute("aria-pressed",String(favoriteOnly));
      const [correct,attempts] = shown?.stats.objective ?? [0,0];
      question.hidden = !current;
      empty.hidden = !shown || fullCount > 0;
      noResults.hidden = !shown || fullCount === 0 || total > 0;
      position.textContent = current ? "第 " + (picker.selectedIndex+1) + " / " + total + " 题" : "";
      completion.textContent = current ? "已做 " + done + " 题" : "";
      progress.max = total || 1;
      progress.value = done;
      kind.textContent = typeLabels[current?.kind] ?? "";
      source.textContent = shown?.sources.find(row => row.id === current?.sourceId)?.name ?? "";
      previous.setAttribute("aria-disabled",String(!editable || !current || picker.selectedIndex <= 0));
      next.setAttribute("aria-disabled",String(!editable || !current || picker.selectedIndex >= total - 1));
      metrics.total.textContent = shown ? fullCount : "—";
      metrics.objective.textContent = attempts ? correct + "/" + attempts : "—";
      metrics.wrong.textContent = shown ? shown.cards.filter(card => card.wrong).length : "—";
      metrics.favorites.textContent = shown ? shown.favorites.length : "—";
      report.hidden = !shown || Object.keys(shown.byDay).length === 0;
      reportEmpty.hidden = !report.hidden;
      const selfStats = shown?.stats.self ?? [0,0];
      self.hidden = selfStats[1] === 0;
      self.textContent = selfStats[1] ? "自评掌握 " + selfStats.join("/") : "";
      const history = shown?.stats.historyObjective ?? [0,0];
      historic.hidden = !shown?.retiredCount;
      historic.textContent = shown?.retiredCount ? "含旧修订/已移除题的历史答对 " + (history[1] ? history.join("/") : "—") : "";
    }
    return {render,filtered,resetFilters};
  }

