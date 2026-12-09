  const capacityRecordFormat = "tiku-learning-chunks-v1";
  const capacityChunkChars = 128 * 1024;
  const capacityMaxChunks = 96;

  function capacityChunkId(id, index) {
    return id + "-part-" + String(index + 1).padStart(3,"0");
  }

  function isCapacityRecord(row, id) {
    return row.kind === "data" && (row.id === id || row.id.startsWith(id + "-part-"));
  }

  function writeCapacityRecord(id, value) {
    const text = serial(value);
    if (text.length <= maxInternalRecordChars) return [{kind:"data",id,text}];
    const parts = [];
    for (let offset = 0; offset < text.length;) {
      if (parts.length === capacityMaxChunks) storageError("INTERNAL_SAMPLE_LIMIT");
      let end = Math.min(offset + capacityChunkChars,text.length);
      const last = text.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff && end < text.length) end--;
      parts.push({kind:"data",id:capacityChunkId(id,parts.length),text:text.slice(offset,end)});
      offset = end;
    }
    return [{kind:"data",id,text:serial({format:capacityRecordFormat,parts:parts.length,characters:text.length})}, ...parts];
  }

  function parseCapacityRecord(text) {
    try { return JSON.parse(text); }
    catch { storageError("LEARNING_INTEGRITY"); }
  }

  function readCapacityRecord(objects, id) {
    const matches = objects.filter(row=>isCapacityRecord(row,id));
    if (!matches.length) return undefined;
    const root = matches.find(row=>row.id===id);
    if (!root) storageError("LEARNING_INTEGRITY");
    const value = parseCapacityRecord(root.text);
    if (value?.format !== capacityRecordFormat) {
      if (matches.length!==1) storageError("LEARNING_INTEGRITY");
      return value;
    }
    if (!exactInternalFields(value,"characters,format,parts") ||
        !Number.isSafeInteger(value.parts) || value.parts < 2 || value.parts > capacityMaxChunks ||
        !Number.isSafeInteger(value.characters) || value.characters <= maxInternalRecordChars ||
        value.characters > value.parts * capacityChunkChars || matches.length !== value.parts+1)
      storageError("LEARNING_INTEGRITY");
    const byId = new Map(matches.map(row=>[row.id,row.text]));
    const parts = [];
    for (let index=0; index<value.parts; index++) {
      const part = byId.get(capacityChunkId(id,index));
      if (!part || part.length > capacityChunkChars) storageError("LEARNING_INTEGRITY");
      const first = part.charCodeAt(0), last = part.charCodeAt(part.length - 1);
      if ((first >= 0xdc00 && first <= 0xdfff) || (last >= 0xd800 && last <= 0xdbff))
        storageError("LEARNING_INTEGRITY");
      parts.push(part);
    }
    const text = parts.join("");
    if (text.length!==value.characters) storageError("LEARNING_INTEGRITY");
    return parseCapacityRecord(text);
  }
