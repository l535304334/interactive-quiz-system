function mountInternalReport(panel,lifecycle,jumpToQuestion) {
    const dialog = panel.querySelector("#dlgReport");
    const body = dialog.querySelector("#reportBody");
    const menu = panel.querySelector("#internal-open-report");
    const listener = {signal:lifecycle.signal};
    let shown = null;
    let charts = [];

    const node = (tag,text,classes) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (classes) el.className = classes;
      return el;
    };
    const pair = values => values[1] ? values.join("/") : "—";
    const ratio = values => values[1] ? Math.round(values[0]*100/values[1]) : null;

    function summarize(data) {
      const shortName = name => name.length > 12 ? name.slice(0,11)+"…" : name;
      const chartNames = new Map(internalSourceLabels(data.sources,shortName));
      const sources = new Map(internalSourceLabels(data.sources).map(([id,name])=>[id,{
        name, chartName:chartNames.get(id), completion:[0,0], objective:[0,0], wrong:0
      }]));
      const cards = new Map(data.cards.map(card=>[card.key,card]));
      const wrong = [];
      for (const q of data.questions) {
        const key = questionKey(q);
        const card = cards.get(key);
        const source = sources.get(q.sourceId);
        source.completion[0] += Number(card.complete);
        source.completion[1]++;
        source.wrong += Number(card.wrong);
        if (card.wrongCount) wrong.push({key,prompt:q.prompt,source:source.name,count:card.wrongCount});
      }
      for (const event of activeLearningAnswers({events:data.history})) {
        if (event.score.kind !== "objective" || !cards.has(questionKey(event))) continue;
        const row = sources.get(event.sourceId).objective;
        row[0] += Number(event.score.correct);
        row[1]++;
      }
      wrong.sort((a,b)=>b.count-a.count);
      return {sources:[...sources.values()].filter(s=>s.completion[1]),wrong:wrong.slice(0,8)};
    }

    function details(title,id,headers,rows) {
      const section = node("details");
      section.append(node("summary",title));
      if (!rows.length) { section.append(node("p","暂无记录","report-empty")); return section; }
      const table = node("table");
      table.id = id;
      const head = table.createTHead().insertRow();
      for (const label of headers) {
        const cell = node("th",label);
        cell.scope = "col";
        head.append(cell);
      }
      const tbody = table.createTBody();
      for (const values of rows) {
        const row = tbody.insertRow();
        for (const value of values) row.append(node("td",value));
      }
      section.append(table);
      return section;
    }

    function draw(container,title,type,labels,datasets,scales) {
      const card = node("section",undefined,"report-chart");
      const box = node("div",undefined,"chart-box");
      const canvas = node("canvas");
      canvas.setAttribute("aria-hidden","true");
      box.append(canvas);
      card.append(node("h3",title),box);
      container.append(card);
      const colors = getComputedStyle(dialog);
      const color = colors.getPropertyValue("--study-sub").trim();
      const grid = colors.getPropertyValue("--study-line").trim();
      for (const axis of Object.values(scales ?? {})) {
        axis.grid = {color:grid};
        axis.ticks = {...axis.ticks,color};
      }
      if (typeof Chart === "function") {
        try {
          const chart = new Chart(canvas,{type,data:{labels,datasets},options:{
            animation:false,responsive:true,maintainAspectRatio:false,color,scales,
            plugins:{legend:{display:datasets.length>1 || type==="doughnut",labels:{color}}}
          }});
          if (chart.ctx) { charts.push(chart); return; }
          chart.destroy();
        } catch {
          Chart.getChart(canvas)?.destroy();
        }
      }
      box.hidden = true;
      card.append(node("p","图表暂不可用，可展开下方数据。","report-empty"));
    }

    function render(data) {
      const {sources,wrong} = summarize(data);
      const stat = data.stats;
      const time = learningTime(Date.now(),data.timeZone);
      const days = Array.from({length:30},(_,i)=>addLearningDays(time.dayKey,i-29));
      const dashboard = node("header",undefined,"report-head");
      dashboard.append(node("h2","学习报告"),node("p","当前题库 · "+time.timeZone));
      const metrics = node("div",undefined,"report-stats");
      for (const [key,label,value] of [
        ["objective","当前客观正确率",pair(stat.objective)],["self","自评掌握比例",pair(stat.self)],
        ["completion","去重完成率",pair(stat.completion)],["history","全历史客观正确率",pair(stat.historyObjective)],
        ["wrong","错题本",data.cards.filter(card=>card.wrong).length],["favorites","收藏",data.favorites.length]
      ]) {
        const card = node("div",undefined,"stat-card stat-"+key);
        const amount = node("b",value);
        amount.dataset.reportMetric = key;
        card.append(amount,node("span",label));
        metrics.append(card);
      }
      const grid = node("div",undefined,"report-grid");
      const daily = days.map(day=>data.byDay[day] ?? {objective:[0,0],selfEvents:0});
      const shortDays = days.map(day=>day.slice(5));
      const theme = getComputedStyle(dialog);
      const palette = ["--study-accent","--study-ok","--study-error","--study-fav"].map(key=>theme.getPropertyValue(key).trim());
      const [accent,ok] = palette;
      const percentAxis = () => ({min:0,max:100,ticks:{callback:value=>value+"%"}});
      const top = sources.slice(0,8);
      const names = top.map(row=>row.chartName);
      const chartSuffix = sources.length > top.length ? "（前 8 个题源）" : "";
      body.replaceChildren(dashboard,metrics,grid);
      draw(grid,"近 30 天答题量","bar",shortDays,[{data:daily.map(row=>row.objective[1]+row.selfEvents),backgroundColor:accent}],{x:{},y:{beginAtZero:true,ticks:{precision:0}}});
      draw(grid,"正确率趋势","line",shortDays,[{data:daily.map(row=>ratio(row.objective)),borderColor:ok,backgroundColor:ok,spanGaps:true}],{x:{},y:percentAxis()});
      draw(grid,"各题源完成率 / 正确率"+chartSuffix,"bar",names,[
        {label:"完成率",data:top.map(row=>ratio(row.completion)),backgroundColor:accent},
        {label:"正确率",data:top.map(row=>ratio(row.objective)),backgroundColor:ok}
      ],{x:{},y:percentAxis()});
      draw(grid,"错题分布"+chartSuffix,"doughnut",names,[{
        data:top.map(row=>row.wrong),backgroundColor:names.map((_,i)=>palette[i%palette.length])
      }]);
      const ranked = [...sources].sort((a,b)=>b.completion[0]/b.completion[1]-a.completion[0]/a.completion[1]);
      if (ranked.length>1 && ranked[0].completion[0]/ranked[0].completion[1] > ranked.at(-1).completion[0]/ranked.at(-1).completion[1]) {
        const rank = node("div",undefined,"report-rank");
        for (const [name,row,style] of [["完成进度最高",ranked[0],"rank-best"],["优先补齐",ranked.at(-1),"rank-weak"]]) {
          const item = node("div",undefined,"rank-card "+style);
          item.append(node("span",name),node("b",row.name),node("span","完成 "+ratio(row.completion)+"%"));
          rank.append(item);
        }
        body.append(rank);
      }
      body.append(
        details("近 30 天数据","report-daily-data",["日期","作答数","客观答对","自评次数"],
          days.flatMap((day,i)=>{const row=daily[i],total=row.objective[1]+row.selfEvents;return total ? [[day,total,pair(row.objective),row.selfEvents]] : [];})),
        details("全部题源数据","report-source-data",["题源","去重完成","客观答对","当前错题"],
          sources.map(row=>[row.name,pair(row.completion),pair(row.objective),row.wrong]))
      );
      const examSection = node("section",undefined,"report-tips");
      examSection.append(node("h3","考试成绩"));
      if (!data.exams.length) examSection.append(node("p","暂无已交卷的考试。","report-empty"));
      else {
        const list = details("考试记录（"+data.exams.length+" 场）","report-exam-data",["日期","得分","未答","待自评"],
          [...data.exams].reverse().map(exam=>[exam.dayKey,pair(exam.grade),exam.unanswered,exam.pendingSelf]));
        list.open = true;
        for (const row of list.querySelectorAll("tbody tr")) row.cells[1].dataset.reportGrade = "";
        examSection.append(list);
      }
      const wrongSection = node("section",undefined,"report-tips");
      wrongSection.append(node("h3","顽固错题"));
      const wrongList = node("div");
      wrongList.id = "report-wrong-list";
      if (!wrong.length) wrongList.append(node("p","暂无错题记录。","report-empty"));
      for (const row of wrong) {
        const button = node("button",undefined,"btn");
        button.type = "button";
        button.dataset.questionKey = row.key;
        button.append(node("span",row.source+" · "+row.prompt),node("strong",row.count+" 次"));
        wrongList.append(button);
      }
      wrongSection.append(wrongList);
      body.append(examSection,wrongSection);
    }

    function clear() {
      for (const chart of charts) chart.destroy();
      charts = [];
      body.replaceChildren();
    }
    menu.addEventListener("click",() => {
      if (!shown || dialog.open) return;
      clear();
      dialog.showModal();
      render(shown);
    },listener);
    dialog.addEventListener("click",event => {
      const close = event.target.closest("[data-action=close-dialog]");
      const target = event.target.closest("button[data-question-key]");
      if (close || target) dialog.close();
      if (target) jumpToQuestion(target.dataset.questionKey);
    },listener);
    dialog.addEventListener("close",() => { if (!dialog.open) clear(); },listener);
    lifecycle.signal.addEventListener("abort",() => {
      if (dialog.open) dialog.close();
      clear();
      shown = null;
    },{once:true});
    return {update(data,enabled){ shown = data; menu.disabled = !enabled; }};
  }

