function parseInternalCsv(text) {
    let values = [], field = "", state = "start", first = 0, startLine = 1, line = 1;
    const records = [];
    function emit(end) {
      const original = text.slice(first,end);
      if (original.trim()) records.push({values:[...values,field],original,location:"第 "+startLine+" 行"});
      if (records.length>maxInternalQuestions+1) storageError("CSV 每批最多 200 道题。");
      values = [];
      field = "";
      state = "start";
    }
    for (let i=0;i<text.length;i++) {
      const char = text[i];
      if (state==="quoted") {
        if (char==='"') {
          if (text[i+1]==='"') { field += '"'; i++; }
          else state="closed";
        } else {
          field+=char;
          if (char==="\n" || (char==="\r" && text[i+1]!=="\n")) line++;
        }
        continue;
      }
      if (char===",") {
        values.push(field);
        if (values.length>=5+internalIds.length) storageError("CSV 第 "+startLine+" 行列数超限。");
        field="";state="start";continue;
      }
      if (char==="\r" || char==="\n") {
        emit(i);
        if (char==="\r" && text[i+1]==="\n") i++;
        first=i+1;
        startLine=++line;
        continue;
      }
      if (state==="closed" || (char==='"' && state!=="start")) storageError("CSV 第 "+line+" 行的引号位置不正确。");
      if (char==='"') state="quoted";
      else { field+=char; state="text"; }
    }
    if (state==="quoted") storageError("CSV 第 "+startLine+" 行开始的引号未闭合。");
    if (first<text.length) emit(text.length);
    return records;
  }

  function csvBankRows(text) {
    return tabularBankRows(parseInternalCsv(text),"CSV");
  }

  function tabularBankRows([header,...records],format) {
    const keys = header?.values.map(value=>value.trim()) ?? [];
    const required = ["source","id","prompt","answer"];
    const allowed = [...required,"type",...internalIds];
    if (new Set(keys).size!==keys.length || !required.every(key=>keys.includes(key)) ||
        keys.some(key=>!allowed.includes(key))) storageError(format+" 表头需要 source、id、prompt、answer。可加 type 和 A–H 选项列，列名不能重复。");
    if (!records.length) storageError(format+" 没有题目。");
    let source;
    const rows=records.map(record=>{
      if (record.values.length!==keys.length) storageError(format+" "+record.location+"的字段数与表头不一致。");
      const fields = Object.fromEntries(keys.map((key,i)=>[key,record.values[i]]));
      const name = fields.source.trim();
      if (source===undefined) source=name;
      if (name!==source) storageError(format+" "+record.location+"的来源不同。每个文件请填写同一个 source。");
      const kind = fields.type?.trim().toLowerCase() || "single";
      const options = internalIds.map(key=>fields[key] ?? "");
      while (options.length && !options.at(-1).trim()) options.pop();
      const raw = fields.answer.trim();
      let answer = raw;
      if (kind==="multiple") answer = raw.split("|").map(item=>item.trim().toUpperCase());
      if (kind==="single") answer = raw.toUpperCase();
      if (kind==="judgment") {
        if (raw.toLowerCase()==="true") answer=true;
        if (raw.toLowerCase()==="false") answer=false;
      }
      if (kind==="self" && !raw) answer=null;
      const draft={id:fields.id.trim(),type:kind,prompt:fields.prompt,answer};
      if (options.length || !["judgment","self"].includes(kind)) draft.options=options;
      return {original:record.original,location:record.location,draft};
    });
    return {source,rows};
  }


  function rejectDuplicateJsonProperties(text) {
    const frames=[];
    for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/g)) {
      const item=token[0];
      if (item==="{") frames.push(new Set());
      else if (item==="[") frames.push(null);
      else if (item==="}" || item==="]") frames.pop();
      else if (frames.at(-1)) {
        let next=token.index+item.length;
        while (/[ \r\n\t]/.test(text[next] ?? "")) next++;
        if (text[next]!==":") continue;
        const key=JSON.parse(item), seen=frames.at(-1);
        if (seen.has(key)) storageError("JSON 含重复字段「"+key+"」，请核对原文后重新导入。");
        seen.add(key);
      }
    }
  }

  async function readInternalReviewFile(file,signal) {
    const ext = file.name.toLowerCase().split(".").at(-1);
    if (ext==="pdf") return readPdfReview(file,signal);
    if (["docx","xlsx"].includes(ext)) {
      const batch=await readOfficeQuestionBank(file,ext,ext==="xlsx",true);
      if (batch.rows.some(row=>row.media)) batch.editableBatch=true;
      return initializeImportReview(batch);
    }
    if (!["csv","json"].includes(ext)) storageError("请选择 JSON、CSV、DOCX、XLSX 或文本 PDF 题库。");
    let text;
    try {
      text = new TextDecoder("utf-8",{fatal:true}).decode(await fileBytes(file,maxInternalFile));
    } catch { storageError("文件须为 UTF-8，且不超过 512 KB。"); }
    if (text.includes("\0")) storageError("文件包含不能读取的空字符，请用 UTF-8 重新导出。");
    let batch;
    if (ext==="csv") batch=csvBankRows(text);
    else {
      let parsed;
      try { parsed=JSON.parse(text); }
      catch { storageError("JSON 格式不完整，请核对文件。"); }
      rejectDuplicateJsonProperties(text);
      if (!exactInternalFields(parsed,"questions,source") || !Array.isArray(parsed.questions) ||
          !parsed.questions.length || parsed.questions.length>maxInternalQuestions)
        storageError("JSON 需要 source 和 questions，每批 1–200 道题。");
      batch={source:parsed.source,rows:parsed.questions.map((draft,index)=>{
        const supported=["id","prompt","type","options","answer"];
        const rejected=draft && typeof draft==="object" && Object.keys(draft).some(key=>!supported.includes(key))
          ? "原题含当前版本不支持的字段。请核对原文并修正 JSON。" : "";
        return {location:"questions["+index+"]",original:JSON.stringify(draft,null,2),draft,rejected};
      })};
    }
    return initializeImportReview(batch);
  }

  function initializeImportReview(batch) {
    if (!visibleText(batch.source,80)) storageError("请填写 1–80 字的题源名称。");
    const issues=internalImportIssues(batch);
    batch.rows.forEach((row,index)=>{row.initialIssue=issues[index];});
    return batch;
  }

  function combineInternalReviewFiles(files) {
    const rows=files.flatMap(({name,batch})=>batch.rows.map(row=>({
      ...row, batchSource:batch.source.trim(), location:name+" · "+row.location
    })));
    if (rows.length>maxInternalQuestions) storageError("单批最多审核 200 道候选题。");
    const combined={fileCount:files.length,editableBatch:true,rows};
    const issues=internalImportIssues(combined);
    rows.forEach((row,index)=>{row.initialIssue=issues[index];});
    return combined;
  }

  function internalImportIssues(batch) {
    const identity=row=>JSON.stringify([row.batchSource ?? batch.source,row.draft?.id]);
    const ids = new Map();
    for (const row of batch.rows) {
      if (row.removed) continue;
      const id = row.draft?.id;
      if (typeof id==="string") {
        const key=identity(row);
        ids.set(key,(ids.get(key) ?? 0)+1);
      }
    }
    return batch.rows.map((row,index)=>{
      if (row.removed) return "";
      if (row.rejected || row.problem) return row.rejected || row.problem;
      if (row.media && !row.pictureConfirmed) return "请核对题图与本题的对应关系。";
      const draft=row.draft;
      if (ids.get(identity(row))>1) return "题号与本批同题源的其他题重复。";
      if (!draft || !Object.hasOwn(draft,"answer") || draft.answer==="") return "缺少明确答案。只有确认无标准答案时才能设为自评题。";
      try { readInternalQuestion(draft,index);return ""; }
      catch (error) { return error.message; }
    });
  }
