
  async function packInternalBackup(learning,receipts,media = []) {
    const data = internalBackupData(learning,receipts,media);
    return {schemaVersion:internalBackupVersion(learning),kind:"tiku-internal-learning",data,digest:await internalHash(serial(data))};
  }

  function snapshotCounts(learning) {
    const activeKeys = new Set(learning.catalog.questions.map(questionKey));
    return {
      questions:learning.catalog.questions.length,done:learning.projection.stats.completion[0],
      wrong:learning.projection.cards.filter(card=>card.wrong).length,
      favorites:learning.favorites.filter(key=>activeKeys.has(key)).length,exams:learning.ledger.exams.length
    };
  }

  function mountInternalSnapshots(panel,port,lifecycle,run,restorePrepared) {
    const field = name=>panel.querySelector("#internal-snapshot-"+name);
    const drawer = panel.querySelector("#internal-snapshots");
    const list = field("list"), status = field("status"), now = field("now");
    const dialog = field("review"), summary = field("summary"), confirmation = field("confirm"), cancel = field("cancel");
    const listener = {signal:lifecycle.signal};
    const active = ()=>!lifecycle.signal.aborted;
    let shown = null, editable = false, observed = "", timer = 0, preview = null, generation = 0, opening = false, restoring = false;
    const time = new Intl.DateTimeFormat("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
    const counts = item=>item.questions+" 道题 · 已做 "+item.done+" · 错 "+item.wrong+" · 藏 "+item.favorites+" · 考试 "+item.exams;
    const errorText = error=>["CAS","SNAPSHOT_CHANGED","WRITE_SUSPENDED","STALE_CAPABILITY"].includes(error.message)
      ? "工作区已变化，请刷新后重试。" : "快照操作失败，当前题库和进度仍可使用。";

    function render(rows) {
      const items = rows.map(item=>{
        const row = document.createElement("div"), info = document.createElement("span"), date = document.createElement("strong");
        row.className = "internal-snapshot-row";
        date.textContent = time.format(item.at);
        info.append(date,document.createTextNode(" "+counts(item)));
        const button = document.createElement("button");
        button.className = "study-quiet";
        button.type = "button";
        button.textContent = "恢复";
        button.dataset.snapshotId = item.id;
        button.disabled = !editable;
        row.append(info,button);
        return row;
      });
      if (!rows.length) {
        const empty = document.createElement("p");
        empty.textContent = "暂无快照。学习进度或题库变化后会自动生成。";
        items.push(empty);
      }
      list.replaceChildren(...items);
    }
    async function refresh() {
      if (!active() || !shown) return;
      const request = ++generation;
      try {
        const rows = await port.listSnapshots();
        if (active() && request===generation) render(rows);
      } catch (error) {
        if (active() && request===generation && editable) status.textContent = errorText(error);
      }
    }
    async function capture(expected,manual=false) {
      try {
        await port.createSnapshot(expected);
        if (active() && manual) status.textContent = "当前工作区快照已保存。";
      } catch (error) {
        if (active() && (manual || !["CAS","SNAPSHOT_CHANGED","WRITE_SUSPENDED","STALE_CAPABILITY"].includes(error.message)))
          status.textContent = "未能创建快照。已有快照已保留。";
      }
      await refresh();
    }
    now.addEventListener("click",()=>{if (editable && shown) void capture(shown.control,true);},listener);
    drawer.addEventListener("toggle",()=>{if (drawer.open) void refresh();},listener);
    list.addEventListener("click",async event=>{
      const button=event.target.closest("[data-snapshot-id]");
      if (!button || !editable || opening || dialog.open) return;
      opening = true;
      try {
        const selected = await port.previewSnapshot(button.dataset.snapshotId);
        if (!active() || !editable || panel.querySelector("dialog[open]") || !panel.querySelector("#examPane").hidden) return;
        preview = selected;
        summary.textContent = "当前工作区："+counts(preview.current)+"。恢复到所选快照："+counts(preview.target)+"。确认后会先保留当前工作区的快照。";
        dialog.showModal();
      } catch (error) { if (active()) status.textContent = errorText(error); }
      finally { opening = false; }
    },listener);
    cancel.addEventListener("click",()=>{if(!restoring) dialog.close();},listener);
    dialog.addEventListener("cancel",event=>{if(restoring) event.preventDefault();},listener);
    dialog.addEventListener("close",()=>{if(!dialog.open){preview=null;summary.textContent="";}},listener);
    confirmation.addEventListener("click",async()=>{
      if (!preview || !editable || restoring) return;
      const selected=preview;
      restoring=cancel.disabled=confirmation.disabled=true;
      summary.textContent="正在保护当前工作区并恢复快照…";
      try {
        await run(async()=>{
          let prepared;
          try { prepared = await port.prepareSnapshotRestore(selected); }
          catch (error) {
            if(active()) { dialog.close();status.textContent=errorText(error); }
            return;
          }
          if (!active() || !dialog.open || preview!==selected) return;
          dialog.close();
          await restorePrepared(prepared);
        });
      } finally {
        restoring=cancel.disabled=false;
        confirmation.disabled=!editable;
      }
    },listener);
    function reset() {
      clearTimeout(timer);
      timer = 0;
      generation++;
      shown = preview = null;
      observed = "";
      if (dialog.open) dialog.close();
      summary.textContent=status.textContent="";
      list.replaceChildren();
    }
    lifecycle.signal.addEventListener("abort",reset,{once:true});
    return {update(data,enabled){
      const first = !shown;
      shown=data;
      editable=enabled;
      now.disabled=!enabled;
      confirmation.disabled=!enabled || restoring;
      for (const button of list.querySelectorAll("[data-snapshot-id]")) button.disabled=!enabled;
      if (!shown) { reset();return; }
      if (first && drawer.open) void refresh();
      if (!enabled || shown.control.revision<=1) return;
      const key = shown.control.root.id;
      if (key===observed) return;
      observed=key;
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if (!active() || shown?.control.root.id!==key) return;
        if (editable) void capture(shown.control);
        else observed="";
      },2000);
    }};
  }
