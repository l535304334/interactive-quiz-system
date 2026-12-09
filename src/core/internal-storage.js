
    async function settleInternalIntent() {
      const intent = await transaction("readonly",io => io.get("journal",intentKey));
      if (intent?.commandId?.startsWith("R-") && intent.expectedReceipt) {
        await confirmReceipt(intent.expectedReceipt);
      } else if (intent?.learning?.examCommand) {
        const cmd = intent.learning.examCommand;
        if (cmd.type !== "exam" || cmd.sessionId !== internalSession || cmd.commandId !== intent.commandId)
          storageError("RECOVERY_REQUIRED");
        const core = learning(internalSession);
        let checked = await core.find(cmd);
        if (checked.state === "NOT_COMMITTED" && checked.code === "RETRY_SAME_COMMAND")
          checked = await core.save(cmd,intent.base,intent.learning.time.observedAt);
        if (!["SUCCESS","CONFLICT"].includes(checked.state)) storageError(checked.code);
      } else if (intent?.commandId?.startsWith("D-") && !intent.learning) {
        let checked = await resolve(intent.commandId,intent.digest,false,true);
        if (checked.code === "RETRY_SAME_COMMAND") {
          checked = await submit({commandId:intent.commandId,digest:intent.digest,expected:intent.base,
            rootId:intent.target.id,objects:intent.replayObjects});
        }
        if (!["SUCCESS","NOT_COMMITTED","CONFLICT"].includes(checked.state)) storageError(checked.code);
      }
    }

    async function internalData() {
      const status = await workspaceStatus();
      if (status.write !== "READY") storageError(status.write);
      const snapshot = await readBusiness();
      return { snapshot, ...await checkedLearning(snapshot,true) };
    }

    const pendingImports = new WeakMap();

    async function previewInternalBank(bank, choice) {
      const {snapshot,learning,media} = await internalData();
      const allMedia = new Map(media.map(asset=>[asset.id,asset]));
      const batch=Array.isArray(bank);
      const banks=batch ? bank : [bank];
      const sources=[];
      let catalog=learning.catalog, added=0, duplicates=0, revised=0;
      for (const candidate of banks) {
        for (const asset of candidate.media ?? []) allMedia.set(asset.id,asset);
        const plan=planInternalImport(catalog,candidate,choice,batch);
        catalog=plan.catalog;
        sources.push(plan.source);
        added+=plan.added;
        duplicates+=plan.duplicates;
        revised+=plan.revised;
      }
      const preview={source:sources.join("、"),added,duplicates,revised};
      const assets=[...allMedia.values()].sort((a,b)=>a.id.localeCompare(b.id));
      if (!internalPicturesMatch(catalog,assets)) storageError("导入题图和题目引用不一致。");
      pendingImports.set(preview,{expected:snapshot.control,catalog,assets});
      return Object.freeze(preview);
    }

    async function importInternalBank(preview) {
      const plan = pendingImports.get(preview);
      if (!plan) storageError("导入预览已失效，请重新选择文件。");
      const {snapshot,learning,receipts} = await internalData();
      if (!equalStorage(tuple(snapshot.control),tuple(plan.expected)))
        storageError("题库已变化。请重新预览导入文件。");
      if (preview.added || preview.revised) {
        const catalog = plan.catalog;
        await writeInternalLearning(internalPublicApi,snapshot,{...learning,catalog,projection:projectLearning(catalog,learning.ledger)},receipts,plan.assets);
      }
      pendingImports.delete(preview);
      return preview;
    }

    async function renameInternalSource(id,name) {
      const {snapshot,learning,receipts} = await internalData();
      const catalog = renameInternalCatalogSource(learning.catalog,id,name);
      if (catalog !== learning.catalog)
        await writeInternalLearning(internalPublicApi,snapshot,{...learning,catalog},receipts);
    }

    async function reorderInternalSource(id,direction) {
      if (direction !== -1 && direction !== 1) storageError("INVALID_SOURCE_ORDER");
      const {snapshot,learning,receipts,media} = await internalData();
      const catalog = reorderInternalCatalogSource(learning.catalog,id,direction);
      if (catalog !== learning.catalog)
        await writeInternalLearning(internalPublicApi,snapshot,{...learning,catalog,projection:projectLearning(catalog,learning.ledger)},receipts,media);
    }

    const pendingSourceRemovals = new WeakMap();

    async function previewRemoveInternalSourceApi(id) {
      const {snapshot,learning} = await internalData();
      const preview = previewRemoveInternalSource(learning.catalog,learning.ledger,learning.favorites,learning.projection,id);
      pendingSourceRemovals.set(preview,{expected:snapshot.control,id});
      return Object.freeze(preview);
    }

    async function removeInternalSource(preview) {
      const plan = pendingSourceRemovals.get(preview);
      if (!plan) storageError("移除预览已失效，请重新选择要移除的题源。");
      const {snapshot,learning,receipts,media} = await internalData();
      if (!equalStorage(tuple(snapshot.control),tuple(plan.expected)))
        storageError("题库或进度已变化。请重新预览后再移除。");
      const protection = await createInternalSnapshot(snapshot.control);
      await previewInternalSnapshot(protection.id);
      const catalog = removeInternalCatalogSource(learning.catalog,plan.id);
      await writeInternalLearning(internalPublicApi,snapshot,{...learning,catalog,projection:projectLearning(catalog,learning.ledger)},receipts,media);
      pendingSourceRemovals.delete(preview);
      return {...preview,snapshotId:protection.id};
    }

    async function toggleInternalFavorite(key) {
      const { snapshot, learning, receipts } = await internalData();
      if (!learning.catalog.questions.some(question => questionKey(question) === key)) storageError("题目已变更。");
      const favorites = new Set(learning.favorites);
      const saved = !favorites.delete(key);
      if (saved) favorites.add(key);
      await writeInternalLearning(internalPublicApi,snapshot,{...learning,favorites:[...favorites]},receipts);
      return saved;
    }

    async function prepareInternalRestore(data) {
      const {snapshot} = await internalData();
      const objects = internalRecords(data.learning,data.receipts,data.media);
      const id = crypto.randomUUID();
      const expected = snapshot.control;
      const prepared = await prepare(expected,"R-"+id,"O-"+id,"P-"+id,"C-"+id,objects);
      const protection = await maintenanceTransaction("readonly",io => material(io,prepared.binding.protection));
      if (!await verified(protection,prepared.binding.protection)) storageError("PROTECTION");
      return {expected,prepared,objects};
    }

    async function applyInternalRestore({expected,prepared,objects}) {
      let next = await begin(expected,prepared);
      next = await stage(next,objects);
      next = await verifyStaged(next);
      if (next.phase === "VERIFIED") next = await publish(next);
      if (next.phase === "ROLLBACK") next = await rollback(next);
      if (next.outcome === "success") return next;
      if (next.outcome === "failure") storageError("RESTORE_ROLLED_BACK");
      storageError("RESTORE_NOT_CONFIRMED");
    }

    const internalPublicApi = Object.freeze({ connect, read:readBusiness, status:workspaceStatus, describe, submit: input => submit(input), query, maintenance, learning, practice, settleInternalIntent });
    return internalPublicApi;
