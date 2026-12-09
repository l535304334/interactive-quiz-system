  function internalAllQuestions(catalog) {
    return [...catalog.questions,...(catalog.retiredQuestions ?? [])];
  }

  function internalSourcesFrom(questions, catalog) {
    const sources = new Map();
    const displayNames = new Map((catalog.sourceNames ?? []).map(row => [row.id,row.name]));
    for (const q of questions) {
      if (!sources.has(q.sourceId))
        sources.set(q.sourceId,{id:q.sourceId,original:q.source,name:displayNames.get(q.sourceId) ?? q.source});
    }
    return [...sources.values()];
  }

  function internalSources(catalog) {
    return internalSourcesFrom(internalAllQuestions(catalog),catalog);
  }

  function internalActiveSources(catalog) {
    return internalSourcesFrom(catalog.questions,catalog);
  }

  function internalCatalogIsValid(catalog) {
    const modern = catalog?.version === 2;
    if (!exactInternalFields(catalog,modern ? "questions,retiredQuestions,sourceNames,timeZone,version" : "questions,timeZone") ||
        catalog.timeZone !== internalTimeZone || !Array.isArray(catalog.questions) || catalog.questions.length > maxInternalQuestions)
      return false;
    if (modern && (!Array.isArray(catalog.retiredQuestions) || !Array.isArray(catalog.sourceNames)))
      return false;
    const items = internalAllQuestions(catalog);
    if ((!modern && items.some(q=>q.kind !== "single")) || !items.every(internalQuestionIsValid) || new Set(items.map(questionKey)).size !== items.length ||
        new Set(catalog.questions.map(internalQuestionIdentity)).size !== catalog.questions.length) return false;
    const exactSources = new Map();
    for (const item of items) {
      if (exactSources.has(item.sourceId) && exactSources.get(item.sourceId) !== item.source) return false;
      exactSources.set(item.sourceId,item.source);
    }
    const aliases = catalog.sourceNames ?? [];
    return new Set(aliases.map(entry => entry?.id)).size === aliases.length &&
      aliases.every(entry => exactInternalFields(entry,"id,name") && exactSources.has(entry.id) && visibleText(entry.name,80));
  }

  function internalQuestionIdentity(q) {
    return serial([q.sourceId,q.questionId]);
  }

  function internalQuestionContent(q) {
    return serial([q.kind,q.prompt,q.options,q.optionLabels,q.answer,q.explanation ?? null,q.picture?.id ?? null]);
  }

  function extendInternalCatalog(catalog) {
    return {...catalog,version:2,retiredQuestions:catalog.retiredQuestions ?? [],sourceNames:catalog.sourceNames ?? []};
  }

  function internalImportTarget(catalog, bank, choice, batch) {
    const sources = internalActiveSources(catalog);
    if (choice === "#new") return {id:"s-"+crypto.randomUUID().replaceAll("-",""),original:bank.source,name:bank.source};
    if (choice) {
      const explicit = sources.find(source => source.id === choice);
      if (!explicit) storageError("所选题源已变更，请重新选择。");
      return explicit;
    }
    const matches = sources.filter(source => source.original === bank.source);
    if (matches.length > 1 || (!matches.length && sources.some(source=>source.name === bank.source)))
      storageError(batch ? "题源「"+bank.source+"」存在同名或改名冲突。请单独选择对应文件，再指定目标题源或创建独立题源。"
        : "文件来源与已有题源显示名称有歧义。请选择目标题源或创建独立题源。");
    if (matches[0]) return matches[0];
    const defaultId = bank.questions[0].sourceId;
    const retired = internalAllQuestions(catalog).some(q => q.sourceId === defaultId);
    return {id:retired ? "s-"+crypto.randomUUID().replaceAll("-","") : defaultId,original:bank.source,name:bank.source};
  }

  function planInternalImport(catalog, bank, choice, batch) {
    const source = internalImportTarget(catalog,bank,choice,batch);
    const active = new Map(catalog.questions.map(q => [internalQuestionIdentity(q),q]));
    const occupied = new Set(internalAllQuestions(catalog).map(questionKey));
    const newHistory = [];
    let added = 0, duplicates = 0;
    for (const incoming of bank.questions) {
      const q = {...incoming,sourceId:source.id,source:source.original};
      const key = internalQuestionIdentity(q);
      const previous = active.get(key);
      if (previous && internalQuestionContent(previous) === internalQuestionContent(q)) {
        duplicates++;
        continue;
      }
      if (previous) {
        newHistory.push(previous);
        q.revisionId = "r-"+crypto.randomUUID().replaceAll("-","");
      } else {
        added++;
      }
      if (occupied.has(questionKey(q))) storageError("题目修订身份冲突，请重新预览。");
      occupied.add(questionKey(q));
      active.set(key,q);
    }
    if (active.size > maxInternalQuestions) storageError("超出内部版本 200 道题上限。");
    const needsNewCatalog = newHistory.length > 0 || bank.questions.some(q=>q.kind !== "single");
    const next = needsNewCatalog ? extendInternalCatalog(catalog) : {...catalog};
    next.questions = [...active.values()];
    if (newHistory.length) next.retiredQuestions = [...next.retiredQuestions,...newHistory];
    return {catalog:next,source:source.name,added,duplicates,revised:newHistory.length};
  }

  function renameInternalCatalogSource(catalog, id, name) {
    if (!visibleText(name,80)) storageError("请输入 1–80 字的题源名称。");
    const normalized = name.trim();
    const source = internalActiveSources(catalog).find(row => row.id === id);
    if (!source) storageError("所选题源已变更，请重新选择。");
    if (source.name === normalized) return catalog;
    const next = extendInternalCatalog(catalog);
    next.sourceNames = next.sourceNames.filter(row => row.id !== id);
    if (source.original !== normalized) next.sourceNames.push({id,name:normalized});
    return next;
  }

  function reorderInternalCatalogSource(catalog, id, direction) {
    if (direction !== -1 && direction !== 1) storageError("无效的题源排序方向。");
    const sources = internalActiveSources(catalog);
    const index = sources.findIndex(row => row.id === id);
    if (index < 0) storageError("所选题源已变更，请重新选择。");
    const target = index + direction;
    if (target < 0 || target >= sources.length) return catalog;
    const order = sources.map(row => row.id);
    [order[index], order[target]] = [order[target], order[index]];
    const grouped = new Map(order.map(sourceId => [sourceId, []]));
    for (const q of catalog.questions) grouped.get(q.sourceId).push(q);
    return { ...catalog, questions: order.flatMap(sourceId => grouped.get(sourceId)) };
  }

  function previewRemoveInternalSource(catalog, ledger, favorites, projection, id) {
    const source = internalActiveSources(catalog).find(row => row.id === id);
    if (!source) storageError("所选题源已变更，请重新选择。");
    const removed = catalog.questions.filter(q => q.sourceId === id);
    const keys = new Set(removed.map(questionKey));
    const revoked = new Set(ledger.events.filter(e => e.type === "undo").map(e => e.target));
    const activeEvents = ledger.events.filter(e => e.type === "answer" && !revoked.has(e.eventId));
    return {
      sourceId:id,
      sourceName:source.name,
      questions:removed.length,
      media:new Set(removed.flatMap(q => q.picture ? [q.picture.id] : [])).size,
      answers:activeEvents.filter(e => keys.has(questionKey(e))).length,
      wrong:projection.cards.filter(card => keys.has(card.key) && card.wrong).length,
      favorites:favorites.filter(key => keys.has(key)).length,
      exams:ledger.exams.filter(exam => exam.rows.some(row => keys.has(questionKey(row.question)))).length,
      remainingQuestions:catalog.questions.length - removed.length
    };
  }

  function removeInternalCatalogSource(catalog, id) {
    const source = internalActiveSources(catalog).find(row => row.id === id);
    const removed = catalog.questions.filter(q => q.sourceId === id);
    if (!source || !removed.length) storageError("所选题源已变更，请重新选择。");
    const next = extendInternalCatalog(catalog);
    next.questions = catalog.questions.filter(q => q.sourceId !== id);
    next.retiredQuestions = [...next.retiredQuestions,...removed];
    return next;
  }


  function internalSourceLabels(sources, format = name=>name) {
    const totals = new Map(), seen = new Map();
    for (const {name} of sources) totals.set(name,(totals.get(name) ?? 0)+1);
    return sources.map(({id,name})=>{
      const index = (seen.get(name) ?? 0)+1;
      seen.set(name,index);
      return [id,format(name)+(totals.get(name)>1 ? " · "+index : "")];
    });
  }

  function replaceInternalSourceOptions(select, sources, preset) {
    const options = preset.concat(internalSourceLabels(sources));
    if (equalStorage(options,[...select.options].map(option => [option.value,option.textContent]))) return;
    const selected = select.value;
    select.replaceChildren(...options.map(([value,label]) => new Option(label,value)));
    if (options.some(([value]) => value === selected)) select.value = selected;
  }
