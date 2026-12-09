function mountOriginalRoutine(panel,lifecycle,saveSettings) {
    const get = id=>panel.querySelector("#"+id);
    const goal = get("dlgGoal"), timer = get("dlgTimer"), reminder = get("dlgEnc");
    const theme = get("btnTheme"), banner = get("original-routine-status");
    const goalInput = get("goalInput"), goalStatus = get("original-goal-status");
    const alarmEnabled = get("alarmEnabled"), alarmLoop = get("alarmLoop");
    const hours = get("alarmHours"), minutes = get("alarmMinutes"), alarmStatus = get("alarmStatusText");
    const goalSave = goal.querySelector('[data-action="goal-save"]');
    const alarmSave = timer.querySelector('[data-action="alarm-save"]');
    const snooze = get("encSnooze");
    const listener = {signal:lifecycle.signal};
    const storageKey = "tiku.internal.routine.runtime.v1";
    const themeNames = {auto:"跟随系统",light:"浅色",dark:"深色"};
    const themeChoices = Object.keys(themeNames);
    const defaults = {day:"",todayMs:0,totalMs:0,alarmRef:"",nextAt:0,systemPeriod:0};
    const active = () => !lifecycle.signal.aborted;
    let runtime = {...defaults}, settings = defaultRoutineSettings, shown = null, settingsBase = null;
    let counts = new Map(), canEdit = false, lastTick = null, lastWall = null, lastSaved = 0;
    let storageWarning = false, goalBase = null, alarmBase = null, answeredDay = null;

    function announce(message) { banner.textContent = message; }
    function storeRuntime() {
      try { localStorage.setItem(storageKey,serial(runtime)); }
      catch { storageWarning = true; announce("设备计时记录无法保存。"); }
    }
    function readRuntime() {
      try {
        const item = localStorage.getItem(storageKey);
        if (item === null) return;
        const saved = JSON.parse(item);
        const valid = saved && (saved.day === "" || dayPattern.test(saved.day)) &&
          typeof saved.alarmRef === "string" && saved.alarmRef.length<=100 &&
          [saved.todayMs,saved.totalMs,saved.nextAt,saved.systemPeriod].every(n=>routineInteger(n,0,Number.MAX_SAFE_INTEGER)) &&
          saved.todayMs <= saved.totalMs;
        if (!valid) throw Error("Invalid timer runtime");
        runtime = saved;
      } catch { storageWarning = true; }
    }
    readRuntime();

    function formatTime(ms) {
      const secs = Math.floor(ms/1000);
      const fields = [Math.floor(secs/3600), Math.floor(secs/60)%60, secs%60];
      return fields.slice(fields[0] ? 0 : 1).map(n=>String(n).padStart(2,"0")).join(":");
    }
    function ratio(done,target) { return target>0 ? Math.min(1,done/target) : 0; }
    function write(id,value) {
      const el = get(id);
      const next = String(value);
      if (el.textContent!==next) el.textContent = next;
    }
    function doneToday() { return counts.get(runtime.day) ?? 0; }
    function streak() {
      if (!runtime.day) return 0;
      let day = counts.has(runtime.day) ? runtime.day : addLearningDays(runtime.day,-1);
      let n = 0;
      while (counts.has(day)) { n++; day=addLearningDays(day,-1); }
      return n;
    }
    function paintGoalPreview() {
      const target = Number(goalInput.value);
      const done = doneToday();
      const percent = Math.round(ratio(done,target)*100);
      get("goalRing").setAttribute("stroke-dashoffset",String(251.3*(1-percent/100)));
      write("goalRingText",percent+"%");
      write("goalDone",done);
      write("goalTarget",target);
      write("goalRemain",Math.max(0,target-done));
    }
    function paint() {
      const done = doneToday();
      const target = settings.dailyGoal;
      write("bbToday",done);
      write("bbGoal",target);
      write("pgGoalText",done+" / "+target);
      const progress = get("pgGoalFill");
      progress.max = target || 1;
      progress.value = target ? done : 0;
      const today = formatTime(runtime.todayMs);
      write("hdrTimerText",today);
      write("bbTimer",today);
      if (timer.open) {
        write("timerToday",today);
        write("timerTotal",formatTime(runtime.totalMs));
        write("timerRemain",Math.max(0,target-done));
        write("timerStreak",streak());
        get("timerRing").setAttribute("stroke-dashoffset",String(326.7*(1-ratio(done,target))));
      }
      if (goal.open) paintGoalPreview();
    }
    function paintAlarm() {
      write("alarmLoopLabel",alarmLoop.checked ? "循环" : "仅一次");
      if (!alarmEnabled.checked) { alarmStatus.textContent = "闹钟未启用"; return; }
      if (runtime.nextAt>0) {
        alarmStatus.textContent = "闹钟运行中 · 约 "+Math.max(0,Math.ceil((runtime.nextAt-Date.now())/60000))+" 分钟后提醒";
      } else alarmStatus.textContent = "保存后生效";
    }
    function blocked() { return panel.querySelector("dialog[open]") || !get("examPane").hidden; }
    function openGoal() {
      if (!canEdit || blocked()) return;
      goalBase = settingsBase;
      goalInput.value = settings.dailyGoal || 100;
      goalStatus.textContent = "";
      goal.showModal();
      paintGoalPreview();
    }
    function openTimer() {
      if (!canEdit || blocked()) return;
      alarmBase = settingsBase;
      alarmEnabled.checked = settings.alarm.enabled && runtime.nextAt>0;
      alarmLoop.checked = settings.alarm.loop;
      hours.value = Math.floor(settings.alarm.minutes/60);
      minutes.value = settings.alarm.minutes%60;
      timer.showModal();
      paint();
      paintAlarm();
    }
    function restartAlarm(alarm) {
      runtime.alarmRef = serial(alarm);
      runtime.nextAt = alarm.enabled ? Date.now()+alarm.minutes*60000 : 0;
      storeRuntime();
    }
    function showNotice(emoji,title,message,custom=false) {
      write("encEmoji",emoji);
      write("encTitle",title);
      write("encText",message);
      write("encDone",doneToday());
      write("encGoal",settings.dailyGoal);
      write("encWrong",shown.cards.filter(card=>card.wrong).length);
      snooze.hidden = !custom;
      reminder.showModal();
    }
    function elapsedInNewDay(start,end,elapsed,day,timeZone) {
      const wallElapsed = end-start;
      if (!elapsed || start===null || wallElapsed<=0 || Math.abs(wallElapsed-elapsed)>2000) return 0;
      let late = end, early = start;
      while (late-early>1) {
        const mid = Math.floor((early+late)/2);
        if (learningTime(mid,timeZone).dayKey===day) late=mid;
        else early=mid;
      }
      return Math.min(elapsed,end-late);
    }
    function tick() {
      if (!active() || !shown || panel.hidden || document.hidden) { lastTick = lastWall = null; return; }
      const now = Date.now(), mono = performance.now();
      const day = learningTime(now,shown.timeZone).dayKey;
      const elapsed = lastTick === null ? 0 : Math.max(0,Math.floor(mono-lastTick));
      lastTick = mono;
      runtime.totalMs += elapsed;
      if (day===runtime.day) runtime.todayMs += elapsed;
      else {
        runtime.day = day;
        runtime.todayMs = elapsedInNewDay(lastWall,now,elapsed,day,shown.timeZone);
        runtime.systemPeriod = 0;
      }
      lastWall = now;
      paint();
      if (mono-lastSaved>=60000) { lastSaved=mono; storeRuntime(); }
      if (blocked()) return;
      const custom = runtime.nextAt>0 && now>=runtime.nextAt;
      const period = Math.floor(runtime.todayMs/1800000);
      const system = period>=2 && period>runtime.systemPeriod;
      if (!custom && !system) return;
      runtime.systemPeriod = period;
      if (custom) runtime.nextAt = settings.alarm.loop ? now+settings.alarm.minutes*60000 : 0;
      storeRuntime();
      showNotice("☕","休息一下",custom ? "已到你设置的提醒时间。" : "已经连续学习一段时间了，起来活动一下。",custom);
    }
    const interval = setInterval(tick,1000);
    function flush() {
      if (active() && shown) storeRuntime();
      lastTick = lastWall = null;
    }
    document.addEventListener("visibilitychange",()=>{ if(document.hidden) flush(); else tick(); },listener);
    addEventListener("pagehide",flush,listener);

    const reason = code=> code==="SETTINGS_CONFLICT" || code==="CAS"
      ? "工作区已更新。关闭并重新打开设置后再保存。"
      : code==="BUSY" ? "工作区正在保存，请稍后再试。" : "设置未确认。请刷新工作区后重试。";
    async function commit(next,feedback,onSuccess,base=settingsBase) {
      if (!canEdit || !active()) return;
      const failure = await saveSettings(next,base);
      if (!active()) return;
      if (failure) { feedback.textContent = reason(failure); return; }
      onSuccess();
    }
    for (const node of panel.querySelectorAll("[data-open-goal]")) node.addEventListener("click",openGoal,listener);
    for (const node of panel.querySelectorAll("[data-open-timer]")) node.addEventListener("click",openTimer,listener);
    for (const dlg of [goal,timer,reminder])
      dlg.querySelector('[data-action="close-dialog"]').addEventListener("click",()=>dlg.close(),listener);
    for (const button of goal.querySelectorAll("[data-goal]")) button.addEventListener("click",()=>{
      goalInput.value=button.dataset.goal; goalStatus.textContent=""; paintGoalPreview();
    },listener);
    goalInput.addEventListener("input",()=>{goalStatus.textContent="";paintGoalPreview();},listener);
    goalSave.addEventListener("click",()=>{
      const value = goalInput.valueAsNumber;
      if (!routineInteger(value,0,9999)) { goalStatus.textContent="请输入 0 到 9999 之间的整数。"; return; }
      void commit({...settings,dailyGoal:value},goalStatus,()=>{goal.close();announce(value ? "每日目标已设为 "+value+" 题。" : "每日目标已关闭。");},goalBase);
    },listener);
    for (const button of timer.querySelectorAll("[data-alarm]")) button.addEventListener("click",()=>{
      const total = Number(button.dataset.alarm);
      hours.value=Math.floor(total/60);minutes.value=total%60;
      alarmEnabled.checked=true;paintAlarm();
    },listener);
    for (const node of [alarmEnabled,alarmLoop,hours,minutes])
      node.addEventListener("input",paintAlarm,listener);
    alarmSave.addEventListener("click",()=>{
      const h=hours.valueAsNumber,m=minutes.valueAsNumber;
      if (!routineInteger(h,0,10) || !routineInteger(m,0,59) || h*60+m>600) {
        alarmStatus.textContent="请输入有效时间，最长 10 小时。";return;
      }
      if (alarmEnabled.checked && h*60+m===0) { alarmStatus.textContent="请至少设置 1 分钟。";return; }
      const alarm={enabled:alarmEnabled.checked,minutes:h*60+m || 45,loop:alarmLoop.checked};
      void commit({...settings,alarm},alarmStatus,()=>{
        restartAlarm(alarm);timer.close();announce(alarm.enabled ? "休息闹钟已设置。" : "休息闹钟已关闭。");
      },alarmBase);
    },listener);
    snooze.addEventListener("click",()=>{
      runtime.nextAt=Date.now()+300000;storeRuntime();reminder.close();announce("闹钟已推迟 5 分钟。");
    },listener);
    theme.addEventListener("click",()=>{
      const next=themeChoices[(themeChoices.indexOf(settings.theme)+1)%themeChoices.length];
      void commit({...settings,theme:next},banner,()=>announce("主题："+themeNames[next]));
    },listener);
    function clearDisplays() {
      for (const dlg of [goal,timer,reminder]) if (dlg.open) dlg.close();
      shown = null; settingsBase=null; goalBase=null; alarmBase=null; counts.clear();
      for (const id of ["bbToday","bbGoal","pgGoalText","hdrTimerText","bbTimer","goalRingText","goalDone","goalTarget",
        "goalRemain","timerToday","timerTotal","timerRemain","timerStreak","encEmoji","encTitle","encText","encDone","encGoal","encWrong"])
        write(id,"");
      goalInput.value=hours.value=minutes.value="";
      alarmEnabled.checked=alarmLoop.checked=false;
      for (const [id,full] of [["goalRing",251.3],["timerRing",326.7]]) get(id).setAttribute("stroke-dashoffset",full);
      get("pgGoalFill").value=0;
      banner.textContent=goalStatus.textContent=alarmStatus.textContent="";
      delete document.documentElement.dataset.studyTheme;
    }
    lifecycle.signal.addEventListener("abort",()=>{
      clearInterval(interval);
      if (shown) storeRuntime();
      clearDisplays();
    },{once:true});
    return {
      answered(event) { if (event.type==="answer") answeredDay=event.dayKey; },
      update(data,editable){
      canEdit=editable;
      for (const node of panel.querySelectorAll("[data-open-goal],[data-open-timer],#btnTheme"))
        node.disabled=!editable;
      goalSave.disabled=alarmSave.disabled=!editable;
      if (!data) { if (shown) clearDisplays(); return; }
      if (shown!==data) {
        const first = !shown;
        shown=data; settingsBase=data.control; settings=data.settings;
        counts=new Map();
        for(const event of activeLearningAnswers({events:data.history}))
          counts.set(event.dayKey,(counts.get(event.dayKey) ?? 0)+1);
        document.documentElement.dataset.studyTheme=settings.theme;
        theme.title="主题："+themeNames[settings.theme];
        theme.setAttribute("aria-label","切换主题，当前"+themeNames[settings.theme]);
        if (runtime.alarmRef!==serial(settings.alarm)) restartAlarm(settings.alarm);
        if (first && storageWarning) announce("设备计时记录暂不可用。");
      }
      tick();
      if (answeredDay===runtime.day && settings.dailyGoal>0 && doneToday()===settings.dailyGoal && !blocked())
        showNotice("🎉","今日目标达成！","已完成 "+settings.dailyGoal+" 题。");
      answeredDay=null;
    }};
  }
