  const internalWorkspace = "InternalWorkspace";
  const internalSession = "internal-practice";
  const internalArchiveId = "restore-history";
  const internalTimeZone = "Asia/Singapore";
  const maxInternalFile = 512 * 1024;
  const maxInternalBackupVersion = 7;
  const maxInternalQuestions = 200;
  const maxInternalBackupEvents = 150;
  const maxInternalBackupSequence = 1000000000;
  const maxInternalRecordChars = 262144;

  async function internalHash(text) {
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)))]
      .map(byte => byte.toString(16).padStart(2,"0")).join("");
  }

  async function downloadInternalJson(prefix, data) {
    const name = prefix + "-" + crypto.randomUUID() + ".json";
    const bytes = encoder.encode(serial(data));
    if (bytes.length > maxInternalFile) storageError("DOWNLOAD_TOO_LARGE");
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset,offset+8192));
    const result = await windowsRpc("save-local-json",{name,content:btoa(binary)});
    if (result.name !== name) storageError("DOWNLOAD_FAILED");
    return name;
  }

  async function createInternalRequest() {
    const button = document.querySelector('[data-action="activation-request"]');
    button.disabled = true;
    try {
      if (!windowsHost) reject("BRIDGE_UNAVAILABLE");
      const env = await windowsRpc("initialize-identity");
      const policy = currentPolicy();
      const claim = {requestVersion:"1",productId:policy.productId,platform:activePlatform,sku:activePlatform,
        orderRef:"TEST-ONLY-ORDER",envKeyHash:env.sha256,artifact:windowsHost.artifact};
      const canonical = serial(Object.fromEntries(Object.keys(claim).sort().map(key => [key,claim[key]])));
      const proof = await windowsChallenge(env,"REQUEST",await internalHash(canonical));
      const name = await downloadInternalJson("activation-request",{claim,raw:env.raw,...proof});
      return display("REQUEST_EXPORTED",activePlatform==="android"
        ? "测试申请已保存到你选择的位置。默认文件名 " + name
        : "测试申请已保存。可从窗口的「工作区 → 打开导出目录」找到 " + name);
    } catch (error) {
      if (error?.message==="DOWNLOAD_CANCELLED") return display("REQUEST_CANCELLED","已取消导出测试申请。");
      return display("REQUEST_FAILED",activePlatform==="android"
        ? "未能保存测试申请。请重试并选择可以写入的位置。"
        : "未能保存测试申请。请重新打开程序后再试。");
    } finally {
      button.disabled = false;
    }
  }

  async function readInternalEpoch(workspace) {
    const databases = await indexedDB.databases();
    if (!databases.some(item => item.name === storageName)) return 0;
    const request = indexedDB.open(storageName,1);
    request.onupgradeneeded = () => request.transaction.abort();
    const db = await storageRequest(request);
    try {
      const tx = db.transaction(stores,"readonly");
      const control = await storageRequest(tx.objectStore("control").get([workspace,"current"]));
      if (!control) {
        const counts = await Promise.all(stores.map(store => storageRequest(tx.objectStore(store).count())));
        if (counts.every(count => count === 0)) return 0;
        storageError("INTEGRITY");
      }
      if (control.workspace !== workspace || !Number.isSafeInteger(control.epoch) || control.epoch < 0)
        storageError("INTEGRITY");
      return control.epoch;
    } finally {
      db.close();
    }
  }

  function internalBackupVersion(learning) {
    return learning.ledger.exams.length ? 3 : (learning.catalog.version ?? 1);
  }

  function internalBackupData(learning, receipts, media = []) {
    if (!internalPicturesMatch(learning.catalog,media)) storageError("MEDIA_INTEGRITY");
    const data = media.length ? {learning,receipts,media} : {learning,receipts};
    const probe = {schemaVersion:internalBackupVersion(learning),kind:"tiku-internal-learning",data,digest:"0".repeat(64)};
    if (receipts.length > maxInternalBackupEvents || learning.ledger.events.length > maxInternalBackupEvents ||
        encoder.encode(serial(probe)).length > maxInternalFile || !internalBackupRecordsFit(learning,receipts))
      storageError("INTERNAL_SAMPLE_LIMIT");
    return data;
  }

  function newInternalLearning() {
    const catalog = { timeZone:internalTimeZone, questions:[] };
    const ledger = emptyLearningLedger();
    return {version:1,catalog,ledger,projection:projectLearning(catalog,ledger),favorites:[]};
  }

  function internalRecords(learning, archive = [], media = []) {
    const rows = [{kind:"data",id:"learning",text:serial(learning)}];
    if (archive.length) rows.push({kind:"data",id:internalArchiveId,text:serial(archive)});
    for (const item of media) rows.push({kind:"media",id:item.id,text:serial(item)});
    return rows;
  }

  function internalBackupRecordsFit(learning, receipts) {
    return internalRecords(learning,receipts).every(row => row.text.length <= maxInternalRecordChars);
  }

  function internalArchive(snapshot) {
    const row = snapshot.data.objects.find(item => item.kind === "data" && item.id === internalArchiveId);
    if (!row) return [];
    const archive = JSON.parse(row.text);
    learningCheck(Array.isArray(archive),"LEARNING_INTEGRITY");
    return archive;
  }

  async function writeInternalLearning(api, snapshot, learning, receipts = [], media = readInternalMedia(snapshot)) {
    internalBackupData(learning,receipts,media);
    const commandId = "D-" + crypto.randomUUID();
    const rootId = commandId;
    const objects = internalRecords(learning,internalArchive(snapshot),media);
    const digest = await api.describe(rootId,objects);
    const input = {commandId,rootId,expected:snapshot.control,objects,digest};
    let result = await api.submit(input);
    if (result.state === "FAILED" && result.retry === "RETRY_SAME_COMMAND") result = await api.submit(input);
    if (result.state !== "SUCCESS") storageError(result.code);
    return result.receipt;
  }

  async function connectInternalWorkspace(authority, check) {
    const epoch = await readInternalEpoch(internalWorkspace);
    check();
    verifiedWorkspaceAuthorities.set(authority,{domain:"commercial",workspace:internalWorkspace,owner:activePlatform,
      generation:1,epoch,permissions:["read","write","maintenance"]});
    const api = bindWorkspaceAuthority(authority,internalWorkspace);
    await api.connect();
    await api.settleInternalIntent();
    const head = await api.status();
    if (activePhases.has(head.phase)) {
      const maintenance = api.maintenance();
      await maintenance.recover(await maintenance.head());
      return connectInternalWorkspace(authority,check);
    }
    if (head.revision === 0 && head.write === "READY") {
      await writeInternalLearning(api,await api.read(),newInternalLearning());
    }
    return api;
  }

  function exactInternalFields(value, fields) {
    return value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).sort().join(",") === fields;
  }

  const visibleText = (value, limit) => typeof value === "string" && value.trim() && value.length <= limit;
  const internalIds = ["A","B","C","D","E","F","G","H"];

  async function normalizeInternalBank(value) {
    if (!exactInternalFields(value,"questions,source") || !visibleText(value.source,80) ||
        !Array.isArray(value.questions) || !value.questions.length || value.questions.length > maxInternalQuestions)
      storageError("题库需要来源名称和 1–200 道题。");
    const source = value.source.trim();
    const sourceId = "s-" + (await internalHash(source)).slice(0,32);
    const seen = new Set();
    const questions = [];
    for (const [index,row] of value.questions.entries()) {
      const parsed = readInternalQuestion(row,index);
      if (seen.has(row.id)) storageError("第 " + (index+1) + " 题与本文件前面的题号重复，请修正后再导入。");
      seen.add(row.id);
      const content = [parsed.prompt,parsed.optionLabels,parsed.answer];
      if (parsed.explanation) content.push(parsed.explanation);
      if (parsed.picture) content.push(["picture",parsed.picture.id]);
      const revisionId = "r-" + (await internalHash(serial(content))).slice(0,32);
      questions.push({sourceId,source,questionId:row.id,revisionId,...parsed});
    }
    return {source,questions};
  }

  function validImportOrigin(origin) {
    return exactInternalFields(origin,"format,location,text") && ["text","pdf","xlsx"].includes(origin.format) &&
      visibleText(origin.location,1500) && visibleText(origin.text,6000);
  }

  function readInternalQuestion(row, index) {
    const invalid = () => storageError("第 " + (index+1) + " 题格式无效，请检查题号、题型、选项和答案。");
    if (!row || typeof row.id !== "string" || !storageId.test(row.id) || !visibleText(row.prompt,1000)) invalid();
    const {origin,explanation,picture,...core}=row;
    if (origin!==undefined && !validImportOrigin(origin) || explanation!==undefined && !visibleText(explanation,1500) ||
        picture!==undefined && !validInternalPicture(picture)) invalid();
    const hasType = Object.hasOwn(row,"type");
    const kind = hasType ? row.type : "single";
    let options = [], optionLabels = {}, answer = row.answer;
    if (kind === "judgment" || kind === "self") {
      if (!exactInternalFields(core,"answer,id,prompt,type") ||
          (kind === "judgment" ? typeof answer !== "boolean" : answer !== null)) invalid();
    } else {
      if (!["single","multiple"].includes(kind) ||
          !exactInternalFields(core,hasType ? "answer,id,options,prompt,type" : "answer,id,options,prompt") ||
          !Array.isArray(row.options) || row.options.length < 2 || row.options.length > internalIds.length ||
          row.options.some(option => !visibleText(option,250))) invalid();
      options = internalIds.slice(0,row.options.length);
      optionLabels = Object.fromEntries(options.map((id,i) => [id,row.options[i].trim()]));
      if (kind === "single") {
        if (!options.includes(answer)) invalid();
      } else {
        if (!Array.isArray(answer) || !answer.length || new Set(answer).size !== answer.length ||
            !answer.every(choice => options.includes(choice))) invalid();
        answer = [...answer].sort();
      }
    }
    return {kind,prompt:row.prompt.trim(),options,optionLabels,answer,
      ...(origin===undefined ? {} : {origin}), ...(explanation===undefined ? {} : {explanation:explanation.trim()}),
      ...(picture===undefined ? {} : {picture})};
  }

  function internalQuestionIsValid(q) {
    if (!q || typeof q!=="object") return false;
    const {origin,explanation,picture,...core}=q;
    if (origin!==undefined && !validImportOrigin(origin) || explanation!==undefined && !visibleText(explanation,1500) ||
        picture!==undefined && !validInternalPicture(picture) ||
        !exactInternalFields(core,"answer,kind,optionLabels,options,prompt,questionId,revisionId,source,sourceId") ||
        !visibleText(q.prompt,1000) || !visibleText(q.source,80) ||
        ![q.sourceId,q.questionId,q.revisionId].every(id => typeof id === "string" && storageId.test(id)) ||
        !Array.isArray(q.options)) return false;
    if (q.kind === "judgment" || q.kind === "self") {
      return q.options.length === 0 && exactInternalFields(q.optionLabels,"") &&
        (q.kind === "judgment" ? typeof q.answer === "boolean" : q.answer === null);
    }
    if (!["single","multiple"].includes(q.kind) || q.options.length < 2 || q.options.length > internalIds.length ||
        !equalStorage(q.options,internalIds.slice(0,q.options.length)) ||
        !exactInternalFields(q.optionLabels,q.options.join(",")) ||
        !Object.values(q.optionLabels).every(label => visibleText(label,250))) return false;
    return q.kind === "single" ? q.options.includes(q.answer) :
      Array.isArray(q.answer) && q.answer.length > 0 && q.answer.every(id => q.options.includes(id)) &&
      equalStorage(q.answer,[...new Set(q.answer)].sort());
  }

  async function readInternalBackupPacket(file) {
    try {
      const text=utf8(await fileBytes(file,maxInternalFile),maxInternalFile);
      const pack=JSON.parse(text);
      rejectDuplicateJsonProperties(text);
      return pack;
    } catch { storageError("备份文件无法读取、已截断或超出 512 KB。"); }
  }

  function recognizedInternalBackupVersion(pack) {
    return pack?.kind==="tiku-internal-learning" && Number.isInteger(pack.schemaVersion) && pack.schemaVersion>0
      ? pack.schemaVersion : null;
  }

  async function readInternalBackup(file) {
    return validateInternalBackupPacket(await readInternalBackupPacket(file));
  }

  async function validateInternalBackupPacket(pack) {
    const fail = () => storageError("备份内容不完整，或学习记录无法验证。");
    const version=recognizedInternalBackupVersion(pack);
    if (version>maxInternalBackupVersion)
      storageError("备份版本更新，请使用能读取这个版本的应用。");
    if (!version || !exactInternalFields(pack,"data,digest,kind,schemaVersion") ||
        !exactInternalFields(pack.data,version>=6 ? "learning,media,receipts" : "learning,receipts") ||
        pack.digest !== await internalHash(serial(pack.data))) fail();
    const { learning, receipts, media = [] } = pack.data;
    if (!exactInternalFields(learning,"catalog,favorites,ledger,projection,version") || learning.version !== 1 ||
        !internalCatalogIsValid(learning.catalog) ||
        !exactInternalFields(learning.ledger,"commits,events,exams,highDay") ||
        !Array.isArray(learning.ledger.events) || !Array.isArray(learning.ledger.commits) ||
        !Array.isArray(learning.ledger.exams) || pack.schemaVersion !== internalBackupVersion(learning) ||
        !Array.isArray(learning.favorites) || !Array.isArray(receipts) ||
        receipts.length !== learning.ledger.commits.length || receipts.length > maxInternalBackupEvents ||
        learning.ledger.events.length > maxInternalBackupEvents || !internalBackupRecordsFit(learning,receipts)) fail();
    if (!internalPicturesMatch(learning.catalog, media)) fail();
    for (const asset of media) {
      const verified=await inspectedOfficePng(fromBase64(asset.content),"备份");
      if (Object.keys(verified).some(key=>verified[key]!==asset[key])) fail();
    }
    const replayCatalog = {...learning.catalog,questions:internalAllQuestions(learning.catalog)};
    const keys = new Set(replayCatalog.questions.map(questionKey));
    if (new Set(learning.favorites).size !== learning.favorites.length ||
        !learning.favorites.every(key => keys.has(key))) fail();

    let ledger = emptyLearningLedger();
    let last = 0;
    for (const receipt of receipts) {
      if (!exactInternalFields(receipt,"commandId,digest,epoch,learning,outcome,revision,root") ||
          !exactInternalFields(receipt.root,"id,seal") ||
          !exactInternalFields(receipt.root.seal,"hash,length")) fail();
      const binding = receipt?.learning;
      if (!binding || typeof binding !== "object") fail();
      const command = binding?.examCommand ?? binding?.practiceCommand;
      const expectedBindingFields = command?.type === "exam"
        ? "examCommand,previousSequence,requestHash,sequence,time"
        : "practiceCommand,previousSequence,requestHash,sequence,time";
      if (!exactInternalFields(binding, expectedBindingFields)) fail();
      const record = command?.type === "exam"
        ? learning.ledger.exams[ledger.exams.length]
        : learning.ledger.events[ledger.events.length];
      if (!command || !["practice","undo","exam"].includes(command.type) || command.sessionId !== internalSession ||
          (command.type === "exam" ? !binding.examCommand || !!binding.practiceCommand : !!binding.examCommand) ||
          !record || record.commandId !== command.commandId ||
          !Number.isSafeInteger(record.epoch) || record.epoch < 0 || !equalStorage(command,learningCommand(command,internalSession)) ||
          receipt.commandId !== command.commandId || receipt.outcome !== "success" || !receipt.root?.seal ||
          !storageId.test(receipt.root.id) || !sha256.test(receipt.root.seal.hash) ||
          !Number.isSafeInteger(receipt.root.seal.length) || receipt.root.seal.length < 1 ||
          !Number.isSafeInteger(binding.sequence) || binding.sequence <= last ||
          binding.sequence > maxInternalBackupSequence ||
          !Number.isSafeInteger(binding.previousSequence) || binding.previousSequence < 0 ||
          binding.previousSequence >= maxInternalBackupSequence ||
          binding.sequence !== binding.previousSequence + 1 ||
          binding.requestHash !== await internalHash(serial([learningRules,internalWorkspace,command])) ||
          receipt.digest !== await internalHash(serial(["learning",receipt.root,binding])) ||
          !equalStorage(binding.time,learningTime(binding.time.observedAt,internalTimeZone))) fail();
      ledger = evolveLearning(replayCatalog,ledger,command,{workspace:internalWorkspace,epoch:record.epoch,
        sequence:binding.sequence,time:binding.time,requestHash:binding.requestHash}).ledger;
      last = binding.sequence;
    }
    if (!equalStorage(ledger,learning.ledger) || !equalStorage(projectLearning(learning.catalog,ledger),normalizeProjectionCompat(learning.projection))) fail();
    return pack.data;
  }

  function internalCounts(stats, questions, favorites, cards) {
    const [correct, attempted] = stats.objective;
    const wrong = cards.filter(card => card.wrong).length;
    return questions + " 道题 · 客观答对 " + (attempted ? correct + "/" + attempted : "—") +
      " · 错题 " + wrong + " · 收藏 " + favorites.length;
  }

  function mountInternalData(panel, port, lifecycle, controls) {
    const field = id => panel.querySelector("#internal-" + id);
    const count = field("counts");
    const status = field("status");
    const imported = field("import-confirm");
    const restored = field("restore-confirm");
    const cancel = field("restore-cancel");
    const favorite = field("favorite");
    const exportButton = field("export");
    const selectBank = field("import");
    const pasteSource = field("paste-source"), pasteText = field("paste-text"), pasteParse = field("paste-parse"), stopImport=field("import-stop");
    let fileSession = null;
    const selectBackup = field("restore");
    const target = field("import-target");
    const sourceManager = field("source-manager");
    const sourceEdit = field("source-edit");
    const sourceName = field("source-name");
    const rename = field("source-rename");
    const moveUp = field("source-move-up");
    const moveDown = field("source-move-down");
    const removeButton = field("source-remove");
    const removeBox = field("source-remove-box");
    const removeSummary = field("source-remove-summary");
    const removeConfirm = field("source-remove-confirm");
    const removeCancel = field("source-remove-cancel");
    let renameAvailable = false;
    let activeSources = [];
    let removePreview = null;

    function clearRemovePreview() {
      removePreview = null;
      removeBox.hidden = true;
      removeSummary.textContent = "";
      removeConfirm.disabled = true;
    }

    function updateRenameControls() {
      const selected = sourceEdit.value;
      const index = selected ? activeSources.findIndex(source => source.id === selected) : -1;
      rename.disabled = !renameAvailable || !selected || !sourceName.value.trim();
      moveUp.disabled = !renameAvailable || index <= 0;
      moveDown.disabled = !renameAvailable || index < 0 || index >= activeSources.length - 1;
      removeButton.disabled = !renameAvailable || !selected;
    }
    const listener = {signal:lifecycle.signal};
    const active = () => !lifecycle.signal.aborted;
    let bank;
    let preview;
    let fromPaste=false, pasteNeedsParse=false;
    const review = mountInternalImportReview(panel,lifecycle,{
      preview:()=>{void controls.run(previewImport);},
      changed:controls.render,
      cancel(){bank=undefined;fromPaste=pasteNeedsParse=false;review.clear();pasteSource.value=pasteText.value="";announce("IMPORT_CANCELLED","已取消整批导入。");controls.render();}
    });

    function announce(code, message) {
      if (!active()) return;
      status.dataset.code = code;
      status.textContent = message;
    }

    function state(shown, current, editable) {
      const available = editable && !!shown;
      count.textContent = shown ? internalCounts(shown.stats,shown.questions.length,shown.favorites,shown.cards) : "";
      selectBank.disabled = selectBackup.disabled = exportButton.disabled = !available;
      target.disabled = !available || !!review.fileCount;
      pasteSource.disabled=pasteText.disabled=pasteParse.disabled=!available;
      const sources = shown?.sources ?? [];
      activeSources = sources;
      replaceInternalSourceOptions(target,sources,[["","按文件题源识别"],["#new","创建独立题源"]]);
      replaceInternalSourceOptions(sourceEdit,sources,[["","选择题源"]]);
      sourceManager.hidden = sources.length === 0;
      renameAvailable = available && sources.length > 0;
      sourceEdit.disabled = sourceName.disabled = !renameAvailable;
      if (removePreview && (!shown || !sources.some(source => source.id === removePreview.sourceId) || sourceEdit.value !== removePreview.sourceId)) clearRemovePreview();
      removeBox.hidden = !removePreview;
      removeConfirm.disabled = !available || !removePreview;
      removeCancel.disabled = !available;
      updateRenameControls();
      favorite.disabled = !available || !current;
      favorite.setAttribute("aria-pressed",String(!!current && !!shown?.favorites.includes(questionKey(current))));
      favorite.textContent = favorite.getAttribute("aria-pressed") === "true" ? "取消收藏" : "收藏此题";
      imported.hidden = !bank;
      imported.disabled = !available || review.dirty;
      review.state(available);
      restored.hidden = cancel.hidden = !preview;
      restored.disabled = !available;
    }

    function reset() {
      fileSession?.abort();
      stopImport.hidden=true;
      pasteSource.value=pasteText.value="";
      fromPaste=pasteNeedsParse=false;
      review.clear();
      bank = preview = undefined;
      activeSources = [];
      clearRemovePreview();
      status.textContent = "";
      status.dataset.code = "";
      selectBank.value = selectBackup.value = sourceName.value = sourceEdit.value = target.value = "";
      state(null,null,false);
    }

    async function previewImport() {
      bank=undefined;
      if (fromPaste && pasteNeedsParse) {announce("PASTE_CHANGED","粘贴内容已更改，请重新分题后确认。");return;}
      try {
        const candidate=await review.bank();
        if (!candidate || !active()) return;
        bank=await port.previewBank(candidate,review.fileCount ? "" : target.value);
        const label=review.fileCount ? review.fileCount+" 份文件，导入到「"+bank.source+"」" : "题源「"+bank.source+"」";
        announce("IMPORT_PREVIEW",label+" · 新增 "+bank.added+" · 重复 "+bank.duplicates
          +" · 新修订 "+bank.revised+"。确认后写入。");
      } catch(error) { announce("INVALID_IMPORT",error.message); }
    }

    for(const input of [pasteSource,pasteText]) input.addEventListener("input",()=>{
      if (!fromPaste) return;
      pasteNeedsParse=true;bank=undefined;
      announce("PASTE_CHANGED","粘贴内容已更改，请重新分题后确认。");
      controls.render();
    },listener);
    pasteParse.addEventListener("click",()=>{
      void controls.run(async()=>{
        preview=bank=undefined;
        clearRemovePreview();
        review.clear();
        try {
          fromPaste=true;pasteNeedsParse=false;
          review.load(readPastedReview(pasteSource.value,pasteText.value));
          await previewImport();
        } catch(error) { announce("INVALID_IMPORT",error.message); }
      });
    },listener);

    stopImport.addEventListener("click",()=>fileSession?.abort(),listener);
    selectBank.addEventListener("change",()=>{
      const files=[...selectBank.files];
      selectBank.value="";
      if (!files.length) return;
      void controls.run(async()=>{
        preview=bank=undefined;
        clearRemovePreview();
        fromPaste=pasteNeedsParse=false;
        review.clear();
        const job=new AbortController();
        fileSession=job;
        const many=files.length>1;
        let currentFile;
        try {
          if (files.length>10) storageError("一次最多选择 10 份题库文件。");
          if (files.reduce((total,file)=>total+file.size,0)>2*1024*1024) storageError("整批文件不能超过 2 MB。");
          const parsed=[];
          for (const file of files) {
            currentFile=file;
            if (many || /\.pdf$/i.test(file.name)) {
              stopImport.hidden=false;
              if (many) announce("PARSING_BATCH","正在离线读取第 "+(parsed.length+1)+" / "+files.length+" 份文件。");
              else announce("PARSING_PDF","正在离线解析 PDF，可取消。");
            }
            const batch=await readInternalReviewFile(file,job.signal);
            if (!active()) return;
            job.signal.throwIfAborted();
            parsed.push({name:file.name,batch});
          }
          currentFile=undefined;
          stopImport.hidden=true;
          review.load(many ? combineInternalReviewFiles(parsed) : parsed[0].batch);
          await previewImport();
        } catch(error) {
          if (job.signal.aborted) announce("IMPORT_CANCELLED","已取消整批导入。");
          else announce("INVALID_IMPORT",(many && currentFile ? currentFile.name+" · " : "")+error.message);
        } finally {
          if (fileSession===job) {fileSession=null;stopImport.hidden=true;}
        }
      });
    },listener);

    imported.addEventListener("click",()=>{
      if (!bank || review.dirty) return;
      void controls.run(async()=>{
        const result=await port.importBank(bank);
        bank=undefined;
        review.clear();
        pasteSource.value=pasteText.value="";
        fromPaste=pasteNeedsParse=false;
        announce("IMPORTED","新增 "+result.added+" 道，跳过重复 "+result.duplicates+" 道，新修订 "+result.revised+" 道。");
      });
    },listener);

    target.addEventListener("change",()=>{
      if (review.loaded) void controls.run(previewImport);
    },listener);
    sourceEdit.addEventListener("change",() => {
      sourceName.value = "";
      clearRemovePreview();
      updateRenameControls();
    },listener);
    sourceName.addEventListener("input",updateRenameControls,listener);
    rename.addEventListener("click",() => {
      if (!renameAvailable || !sourceEdit.value || !sourceName.value.trim()) return;
      void controls.run(async () => {
        await port.renameSource(sourceEdit.value,sourceName.value);
        sourceName.value = "";
        bank = preview = undefined;
        clearRemovePreview();
        review.clear();
        announce("SOURCE_RENAMED","题源名称已保存。");
      });
    },listener);
    async function moveSelectedSource(direction) {
      const selected = sourceEdit.value;
      if (!renameAvailable || !selected) return;
      await controls.run(async () => {
        if (!panel.querySelector("#examPane").hidden) {
          announce("DATA_ERROR","考试进行中不能调整题源顺序，请先结束或放弃本场考试。");
          return;
        }
        bank = preview = undefined;
        clearRemovePreview();
        review.clear();
        await port.reorderSource(selected,direction);
        sourceEdit.value = selected;
        announce("SOURCE_REORDERED","题源顺序已更新，题目身份与学习记录保持不变。");
      });
    }
    moveUp.addEventListener("click",() => { void moveSelectedSource(-1); },listener);
    moveDown.addEventListener("click",() => { void moveSelectedSource(1); },listener);
    removeButton.addEventListener("click",() => {
      if (!renameAvailable || !sourceEdit.value) return;
      void controls.run(async () => {
        if (!panel.querySelector("#examPane").hidden) {
          announce("DATA_ERROR","考试进行中不能移除题源，请先结束或放弃本场考试。");
          return;
        }
        bank = preview = undefined;
        clearRemovePreview();
        review.clear();
        const impact = await port.previewRemoveSource(sourceEdit.value);
        if (!active()) return;
        removePreview = impact;
        removeSummary.textContent = "将移出「" + impact.sourceName + "」共 " + impact.questions + " 道题"
          + "（关联题图 " + impact.media + " 张、有效作答 " + impact.answers + " 条、当前错题 " + impact.wrong
          + " 道、当前收藏 " + impact.favorites + " 项、关联历史考试 " + impact.exams
          + " 场）。确认前会自动创建并验证当前工作区的全量保护快照；移除后这些题目退出当前练习与统计，历史统计和已交卷成绩仍保留，可随时从快照或备份恢复。";
        removeBox.hidden = false;
        announce("SOURCE_REMOVE_PREVIEW","已生成题源移除影响预览，确认后将先验证全量保护快照再移出当前题库。");
      });
    },listener);
    removeCancel.addEventListener("click",() => {
      clearRemovePreview();
      announce("SOURCE_REMOVE_CANCELLED","已取消移除题源，当前题库和进度未变化。");
      controls.render();
    },listener);
    removeConfirm.addEventListener("click",() => {
      const pending = removePreview;
      if (!pending) return;
      void controls.run(async () => {
        if (!panel.querySelector("#examPane").hidden) {
          announce("DATA_ERROR","考试进行中不能移除题源，请先结束或放弃本场考试。");
          return;
        }
        clearRemovePreview();
        const result = await port.removeSource(pending);
        sourceEdit.value = "";
        sourceName.value = "";
        bank = preview = undefined;
        review.clear();
        announce("SOURCE_REMOVED","已移除「" + result.sourceName + "」（" + result.questions + " 道题），移除前的全量保护快照已保存，历史统计与已交卷成绩已保留。");
      });
    },listener);

    favorite.addEventListener("click",() => {
      const current = controls.current();
      if (!current) return;
      void controls.run(async () => {
        const saved = await port.toggleFavorite(questionKey(current));
        announce("FAVORITE_SAVED",saved ? "已收藏。" : "已取消收藏。");
      });
    },listener);

    exportButton.addEventListener("click",() => {
      void controls.run(async () => {
        const {learning,receipts,media} = await port.backup();
        const pack = await packInternalBackup(learning,receipts,media);
        const name = await downloadInternalJson("learning-backup",pack);
        announce("BACKUP_SAVED","备份已保存。可从窗口的「工作区 → 打开导出目录」找到 " + name);
      });
    },listener);

    selectBackup.addEventListener("change",() => {
      const file = selectBackup.files[0];
      selectBackup.value = "";
      if (!file) return;
      void controls.run(async () => {
        bank = preview = undefined;
        clearRemovePreview();
        review.clear();
        let data;
        try { data = await readInternalBackup(file); }
        catch (error) { announce("INVALID_BACKUP",error.message.startsWith("备份版本更新") ? error.message : "备份文件不完整或格式无效，工作区未修改。"); return; }
        preview = await port.prepareRestore(data);
        const { learning } = data;
        const activeKeys = new Set(learning.catalog.questions.map(questionKey));
        const activeFavoriteCount = learning.favorites.filter(key => activeKeys.has(key)).length;
        announce("RESTORE_PREVIEW","已验证当前工作区的保护快照。备份将替换当前题库和进度："
          + learning.catalog.questions.length + " 道题、" + learning.ledger.events.length + " 条记录、"
          + activeFavoriteCount + " 项收藏"+(data.media?.length ? "、"+data.media.length+" 张题图" : "")+"。");
      });
    },listener);

    cancel.addEventListener("click",() => {
      preview = undefined;
      announce("CANCELLED","已取消恢复，当前题库和进度仍可使用。");
      controls.render();
    },listener);

    restored.addEventListener("click",() => {
      if (!preview) return;
      void controls.run(async () => {
        const pending = preview;
        preview = undefined;
        await restorePrepared(pending);
      });
    },listener);
    async function restorePrepared(pending) {
      let rolledBack = false;
      try { await port.applyRestore(pending); }
      catch (error) {
        if (error.message === "OUTCOME_UNKNOWN") {
          endWindowsSession();
          display("RESTORE_OUTCOME_UNKNOWN","恢复结果暂时无法确认。请关闭再打开程序，核对已保存的恢复结果。");
          return;
        }
        if (error.message !== "RESTORE_ROLLED_BACK") throw error;
        rolledBack = true;
      }
      try {
        const encoded = await windowsLicenseState("readonly");
        if (typeof encoded !== "string") storageError("LICENSE_STATE");
        endWindowsSession();
        await activateWindowsBytes(fromBase64(encoded),false);
      } catch {
        endWindowsSession();
        display("LICENSE_STATE",rolledBack
          ? "备份未应用。请关闭再打开程序，重新载入原题库和学习进度。"
          : "恢复已经提交。请重开程序，让测试许可重新确认工作区。");
        return;
      }
      const updated = panel.querySelector("#internal-status");
      updated.dataset.code = rolledBack ? "RESTORE_ROLLED_BACK" : "RESTORED";
      updated.textContent = rolledBack ? "备份未应用。原题库和学习进度已恢复，可继续刷题。" : "已恢复，题库和进度已重新载入。";
      if (rolledBack) panel.querySelector("#internal-bank-tools").open = true;
    }
    return {state,reset,announce};
  }
