function mountInternalImportReview(panel,lifecycle,actions) {
    const get = suffix=>panel.querySelector("#internal-import-"+suffix);
    const shell = get("review"), list = get("review-list"), workbench = get("workbench");
    const type = get("type"), prompt = get("prompt"), answer = get("answer"), id = get("row-id");
    const fields = get("fields"), location = get("location"), original = get("original"), status = get("issue");
    const cancel = get("cancel"), ack=get("ack"), listener={signal:lifecycle.signal};
    const explanation=get("explanation"), remove=get("delete-row");
    const picture=get("picture"), verifyPicture=get("confirm-picture");
    const options = internalIds.map(letter=>{
      const label = document.createElement("label"), input = document.createElement("textarea");
      label.textContent = "选项 "+letter;
      input.rows=1;
      input.maxLength=250;
      label.append(input);
      get("options").append(label);
      return input;
    });
    const instructions={single:"填写一个选项字母，例如 A。",multiple:"用竖线分隔答案，例如 A|C。",
      judgment:"填写 true（正确）或 false（错误）。",self:"已确认为无标准答案，练习时自评。"};
    let batch, index=-1, issues=[], dirty=false, enabled=false;

    function clear() {
      batch=undefined;index=-1;issues=[];dirty=false;
      shell.hidden=true;shell.open=false;
      list.replaceChildren();workbench.hidden=true;
      original.textContent=location.textContent=status.textContent=get("origin-span").textContent="";
      id.value=type.value=prompt.value=answer.value=explanation.value="";
      for (const option of options) option.value="";
      cancel.hidden=true;ack.checked=false;verifyPicture.hidden=true;
      paintInternalPicture(picture,null,"");
    }
    function paintFields() {
      const kind=type.value;
      get("options").hidden=["judgment","self"].includes(kind);
      answer.parentElement.hidden=kind==="self";
      get("answer-hint").textContent=instructions[kind] ?? "请选择题型。";
      const conflictingOptions=!!batch?.rows[index]?.draft && Object.hasOwn(batch.rows[index].draft,"options");
      get("ack-label").hidden=kind!=="self" && !(kind==="judgment" && conflictingOptions);
      get("ack-text").textContent=kind==="self" ? "确认此题没有标准答案" : "确认这道判断题可以移除原选项";
    }
    function rowStatus(at) {
      const row=batch.rows[at];
      return row.rejected ? "拒绝" : issues[at] ? "需审核" : row.pictureConfirmed ? "已确认题图" : row.edited ? "已修正" : "自动通过";
    }
    function renderList() {
      if (!batch) return;
      cancel.hidden=false;
      const blocked=issues.filter(Boolean).length;
      const count=batch.rows.filter(row=>!row.removed).length;
      get("review-title").textContent="导入审核 · "+(batch.fileCount ? batch.fileCount+" 份文件 · " : "")+count+" 题"+(blocked ? "，"+blocked+" 题待处理" : "");
      list.replaceChildren(...batch.rows.flatMap((row,at)=>{
        if (row.removed) return [];
        const button=document.createElement("button");
        button.type="button";button.className="study-quiet";button.dataset.importRow=at;
        button.textContent=row.location+" · "+rowStatus(at);
        button.setAttribute("aria-pressed",String(index===at));
        button.disabled=!enabled;
        return [button];
      }));
    }
    function show(at) {
      if (!batch?.rows[at] || batch.rows[at].removed) return;
      index=at;dirty=false;
      const row=batch.rows[at], q=row.draft ?? {};
      workbench.hidden=false;
      location.textContent="原文 · "+row.location;
      original.textContent=row.original;
      paintInternalPicture(picture,row.media,"题图来源 · "+(row.media?.paragraph ? "Word 第 "+row.media.paragraph+" 段" : row.location+" "+(row.media?.cell ?? "")));
      verifyPicture.hidden=!row.media || !!row.pictureConfirmed;
      get("origin-span").textContent=q.origin?.location ?? "";
      status.textContent=issues[at] || (row.initialIssue ? "首轮问题："+row.initialIssue+" 已修正。" : "");
      fields.hidden=!!row.rejected;
      remove.hidden=!batch.editableBatch;
      get("explanation-label").hidden=!batch.editableBatch;
      explanation.value=q.explanation ?? "";
      id.value=typeof q.id==="string" ? q.id : "";
      type.value=q.type ?? "single";
      prompt.value=typeof q.prompt==="string" ? q.prompt : "";
      for (const [i,input] of options.entries()) input.value=Array.isArray(q.options) && typeof q.options[i]==="string" ? q.options[i] : "";
      ack.checked=q.type==="self" && q.answer===null && !Object.hasOwn(q,"options");
      answer.value=Array.isArray(q.answer) ? q.answer.join("|") : q.answer==null ? "" : String(q.answer);
      paintFields();
      renderList();
    }
    function markDirty() {
      if (!batch || index<0 || fields.hidden) return;
      dirty=true;
      status.textContent="本题有未应用的修改。";
      actions.changed();
    }
    list.addEventListener("click",event=>{
      const button=event.target.closest("button[data-import-row]");
      if (!button || !enabled || dirty) {
        if (button && dirty) status.textContent="请先应用或放弃当前题目的修改。";
        return;
      }
      show(Number(button.dataset.importRow));
    },listener);
    fields.addEventListener("input",markDirty,listener);
    type.addEventListener("change",()=>{ack.checked=false;paintFields();markDirty();},listener);
    get("discard").addEventListener("click",()=>{if (enabled && batch && index>=0) {show(index);actions.preview();}},listener);
    get("validate").addEventListener("click",()=>{
      if (!enabled || !batch?.rows[index] || fields.hidden) return;
      if (!get("ack-label").hidden && !ack.checked) {status.textContent="请先明确确认，再应用修改。";return;}
      const q={id:id.value.trim(),type:type.value,prompt:prompt.value,answer:answer.value.trim()};
      if (q.type==="multiple") q.answer=q.answer.split("|").map(value=>value.trim().toUpperCase());
      if (q.type==="single") q.answer=q.answer.toUpperCase();
      if (q.type==="judgment") {
        const key=q.answer.toLowerCase();
        if (key==="true" || key==="false") q.answer=key==="true";
      }
      if (q.type==="self") q.answer=null;
      if (!["judgment","self"].includes(q.type)) {
        q.options=options.map(input=>input.value);
        while (q.options.length && !q.options.at(-1).trim()) q.options.pop();
      }
      if (batch.rows[index].draft.origin) q.origin=batch.rows[index].draft.origin;
      if (batch.editableBatch && explanation.value.trim()) q.explanation=explanation.value.trim();
      const row=batch.rows[index];
      if (row.media && (q.id!==row.draft.id || q.prompt!==row.draft.prompt)) row.pictureConfirmed=false;
      row.draft=q;
      batch.rows[index].problem="";
      batch.rows[index].edited=true;
      issues=internalImportIssues(batch);
      show(index);
      actions.preview();
    },listener);
    remove.addEventListener("click",()=>{
      if (!enabled || !batch?.editableBatch || !batch.rows[index]) return;
      batch.rows[index].removed=true;
      issues=internalImportIssues(batch);
      dirty=false;index=-1;workbench.hidden=true;
      renderList();
      const next=batch.rows.findIndex((row,at)=>!row.removed && issues[at]);
      if (next>=0) show(next);
      actions.preview();
    },listener);
    verifyPicture.addEventListener("click",()=>{
      const row=batch?.rows[index];
      if (!enabled || !row?.media || dirty) return;
      row.pictureConfirmed=true;
      issues=internalImportIssues(batch);
      show(index);
      actions.preview();
    },listener);
    cancel.addEventListener("click",()=>{if(enabled && batch) actions.cancel();},listener);
    async function reviewedBank(source, rows) {
      const media=new Map();
      const questions=rows.map(({draft,media:attachment,location,original})=>{
        if (!attachment) return draft;
        const {cell,paragraph,...asset}=attachment;
        media.set(asset.id,asset);
        const picture=paragraph ? {paragraph,id:asset.id} : {cell,id:asset.id};
        return {...draft,picture,origin:draft.origin ?? {format:"xlsx",location:location+" · "+cell,text:original}};
      });
      const bank=await normalizeInternalBank({source,questions});
      return media.size ? {...bank,media:[...media.values()]} : bank;
    }

    lifecycle.signal.addEventListener("abort",clear,{once:true});
    return {
      clear,
      get dirty(){return dirty;},
      get loaded(){return !!batch;},
      get fileCount(){return batch?.fileCount ?? 0;},
      load(data) {
        clear();
        batch=data;issues=internalImportIssues(batch);
        shell.hidden=false;shell.open=!!batch.fileCount || issues.some(Boolean);
        renderList();
        const blocked=issues.findIndex(Boolean);
        if (blocked>=0) show(blocked);
      },
      state(available) {
        enabled=available;
        cancel.disabled=!available;
        for(const control of shell.querySelectorAll("button,input,textarea,select")) control.disabled=!available;
        verifyPicture.disabled=!available || dirty;
      },
      async bank() {
        if (!batch || dirty) return null;
        if (issues.some(Boolean)) storageError("请处理全部待审核或拒绝项，再确认导入。");
        const activeRows=batch.rows.filter(row=>!row.removed);
        if (!activeRows.length) storageError("本批没有可提交的题目。");
        if (!batch.fileCount) return reviewedBank(batch.source,activeRows);
        const groups=new Map();
        for (const row of activeRows) {
          if (!groups.has(row.batchSource)) groups.set(row.batchSource,[]);
          groups.get(row.batchSource).push(row);
        }
        return Promise.all([...groups].map(([source,rows])=>reviewedBank(source,rows)));
      }
    };
  }

