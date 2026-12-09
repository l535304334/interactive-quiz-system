const defaultRoutineSettings = Object.freeze({
    dailyGoal:0,theme:"auto",alarm:Object.freeze({enabled:false,minutes:45,loop:false})
  });

  function routineInteger(value,min,max) {
    return Number.isSafeInteger(value) && value>=min && value<=max;
  }

  function validRoutineSettings(value) {
    return exactInternalFields(value,"alarm,dailyGoal,theme") &&
      routineInteger(value.dailyGoal,0,9999) && ["auto","light","dark"].includes(value.theme) &&
      exactInternalFields(value.alarm,"enabled,loop,minutes") &&
      typeof value.alarm.enabled==="boolean" && typeof value.alarm.loop==="boolean" &&
      routineInteger(value.alarm.minutes,1,600);
  }

  function validInternalLearningShape(doc) {
    if (Object.hasOwn(doc,"settings")) return exactInternalFields(doc,"catalog,favorites,ledger,projection,settings,version") &&
      validRoutineSettings(doc.settings);
    return exactInternalFields(doc,"catalog,favorites,ledger,projection,version");
  }

