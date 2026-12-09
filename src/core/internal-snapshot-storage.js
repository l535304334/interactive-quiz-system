
    const snapshotLimit = 10;
    const snapshotIndexKey = "$snapshot-index";
    const snapshotKey = id => "$snapshot:" + id;

    async function snapshotIndex(io) {
      const rows = await io.get("journal",snapshotIndexKey) ?? [];
      if (!Array.isArray(rows) || rows.length>snapshotLimit ||
          !rows.every(row=>row && typeof row.id === "string" && storageId.test(row.id) && Number.isSafeInteger(row.at) && row.at>=0 && row.at<=8640000000000000 &&
            [row.questions,row.done,row.wrong,row.favorites,row.exams].every(n=>Number.isSafeInteger(n) && n>=0)) ||
          new Set(rows.map(row=>row.id)).size!==rows.length) storageError("SNAPSHOT_INDEX");
      return rows;
    }

    async function listInternalSnapshots() {
      need("read");
      return maintenanceTransaction("readonly",snapshotIndex);
    }

    async function createInternalSnapshot(expected) {
      const {snapshot,learning,receipts,media} = await internalData();
      if (!equalStorage(tuple(snapshot.control),tuple(expected))) storageError("SNAPSHOT_CHANGED");
      const id = snapshot.control.root.id;
      const pack = await packInternalBackup(learning,receipts,media);
      const existing = await maintenanceTransaction("readonly",async io=>{
        await compare(io,expected);
        const row = (await snapshotIndex(io)).find(entry=>entry.id===id);
        if (!row) return null;
        if (!equalStorage(await io.get("journal",snapshotKey(id)),pack)) storageError("SNAPSHOT_INTEGRITY");
        return row;
      });
      if (existing) return existing;
      await readInternalBackup(new File([serial(pack)],"snapshot.json"));
      const item = {id,at:Date.now(),...snapshotCounts(learning)};
      return maintenanceTransaction("readwrite",async io=>{
        const current = await compare(io,expected);
        if (!writablePhases.has(current.phase)) storageError("MAINTENANCE");
        const rows = await snapshotIndex(io);
        const duplicate = rows.find(row=>row.id===id);
        if (duplicate) {
          if (!equalStorage(await io.get("journal",snapshotKey(id)),pack)) storageError("SNAPSHOT_INTEGRITY");
          return duplicate;
        }
        const next = [item,...rows].slice(0,snapshotLimit);
        await io.add("journal",snapshotKey(id),pack);
        await io.put("journal",snapshotIndexKey,next);
        for (const expired of rows.slice(snapshotLimit-1)) await io.remove("journal",snapshotKey(expired.id));
        return item;
      });
    }

    const snapshotPreviews = new WeakMap();

    async function previewInternalSnapshot(id) {
      validStorageId(id);
      const {snapshot,learning} = await internalData();
      const pack = await maintenanceTransaction("readonly",async io=>{
        await compare(io,snapshot.control);
        if (!(await snapshotIndex(io)).some(row=>row.id===id)) storageError("SNAPSHOT_MISSING");
        const stored = await io.get("journal",snapshotKey(id));
        if (!stored) storageError("SNAPSHOT_MISSING");
        return stored;
      });
      const data = await readInternalBackup(new File([serial(pack)],"snapshot.json"));
      const preview = Object.freeze({current:snapshotCounts(learning),target:snapshotCounts(data.learning)});
      snapshotPreviews.set(preview,{expected:snapshot.control,data});
      return preview;
    }

    async function prepareInternalSnapshotRestore(preview) {
      const binding = snapshotPreviews.get(preview);
      if (!binding) storageError("SNAPSHOT_CHANGED");
      await createInternalSnapshot(binding.expected);
      const prepared = await prepareInternalRestore(binding.data,binding.expected);
      snapshotPreviews.delete(preview);
      return prepared;
    }
