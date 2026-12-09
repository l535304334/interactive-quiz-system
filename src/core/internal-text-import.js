const textTypes={单选:"single",单选题:"single",single:"single",多选:"multiple",多选题:"multiple",multiple:"multiple",
    判断:"judgment",判断题:"judgment",judgment:"judgment",自评:"self",自评题:"self",self:"self"};
  const textNumber=/^(?:第\s*([0-9０-９零〇一二三四五六七八九十百两]+)\s*题\s*[：:、.]?\s*|(?:Question|Q)\s*([0-9]+)\s*[.、):：]\s*|([0-9０-９]+|[一二三四五六七八九十百两]+)(?:[.．](?![0-9０-９])|[、)）])\s*)/i;
  const textOption=/^([A-HＡ-Ｈa-hａ-ｈ])\s*[.．、)）:：]\s*/;
  function textNumberKey(input) {
    const value=input.normalize("NFKC");
    if (/^\d{1,9}$/.test(value)) return "q-"+Number(value);
    const digits="零一二三四五六七八九";
    const normalized=value.replaceAll("两","二").replaceAll("〇","零");
    const match=/^(?:([一二三四五六七八九])百)?(?:(?:零?([一二三四五六七八九])?十))?(?:零?([一二三四五六七八九]))?$/.exec(normalized);
    if (!match || !normalized.length) return "q-"+Array.from(normalized,c=>c.codePointAt(0).toString(16)).join("-");
    const [,hundred,ten,one]=match;
    const n=(hundred ? digits.indexOf(hundred)*100 : 0)+(normalized.includes("十") ? (ten ? digits.indexOf(ten) : 1)*10 : 0)+(one ? digits.indexOf(one) : 0);
    return "q-"+n;
  }
  const textLabel=(line)=>textNumber.exec(line.trim());
  const explicitTextType=/^[【\[]\s*([^】\]]+)\s*[】\]]\s*/;
  const answerLabel=/^(?:参考答案|正确答案|答案|Answer)\s*[:：]\s*/i;
  const explanationLabel=/^(?:答案解析|解析|解答|Explanation)\s*[:：]\s*/i;
  function textAnswer(value,kind,choices) {
    const clean=value.trim().normalize("NFKC");
    if (/^(?:无标准答案|无固定答案|no standard answer)$/i.test(clean)) return {kind:"self",answer:null};
    if (!(clean.toUpperCase()==="F" && (kind==="single" || kind==="multiple" || choices)) &&
        /^(?:true|false|正确|错误|对|错|√|×|✗|✓|T|F)$/i.test(clean))
      return {kind:"judgment",answer:/^(?:true|正确|对|√|✓|T)$/i.test(clean)};
    if (clean.length <= 64 && /^[A-H\s|,、，]+$/i.test(clean) && /^[A-H]/i.test(clean) && /[A-H]$/i.test(clean) && !/[|,、，]\s*[|,、，]/.test(clean)) {
      const letters=clean.toUpperCase().match(/[A-H]/g);
      if (letters && letters.length >= 1 && new Set(letters).size===letters.length) return {kind:letters.length===1?"single":"multiple",answer:letters.length===1 ? letters[0] : letters};
    }
    return null;
  }
  function readPastedReview(source,raw) {
    if (!visibleText(raw,128*1024) || encoder.encode(raw).length>128*1024)
      storageError("请粘贴不超过 128 KB 的文本。");
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/.test(raw))
      storageError("文本含乱码或控制字符，请重新复制原文。");
    const lines=raw.split(/\r\n|\n|\r/).map((text,index)=>({text,location:"第 "+(index+1)+" 行"}));
    return parseQuestionText(source,lines,"text");
  }
  function parseQuestionText(source,lines,format) {
    const drafts=[], keys=new Map(), separate=[];
    let current=null, answerKey=false, sectionType="";
    function add(id,line,content,problem="") {
      const marker=explicitTextType.exec(content);
      const tag=marker?.[1].trim().toLowerCase();
      const type=marker ? (Object.hasOwn(textTypes,tag) ? textTypes[tag] : "") : sectionType;
      const first=marker && type ? content.slice(marker[0].length) : content;
      current={id,sourceLines:[line],stem:[first],options:[],answers:[],explanation:[],type,part:"stem",attachment:line.attachment,problem:problem || line.review || (marker && !type ? "题型标记无法识别。" : "")};
      drafts.push(current);
      if (!keys.has(id)) keys.set(id,[]);
      keys.get(id).push(current);
    }
    for (const line of lines) {
      const value=line.text.trim();
      if (/^(?:参考答案|答案汇总|Answer\s*Key)\s*[:：]?$/i.test(value)) {
        if (line.attachment) storageError(line.location+"的题图归属无法确认。");
        answerKey=true;current=null;continue;
      }
      if (answerKey) {
        if (line.attachment) storageError(line.location+"的图片须放在题干，不能放在答案汇总。");
        if (!value) continue;
        const key=textLabel(value) ?? /^([0-9]+)\s*[:：]\s*/.exec(value);
        if (!key) { separate.push({line,id:"",answer:value});continue; }
        separate.push({line,id:textNumberKey(key[1] ?? key[2] ?? key[3]),answer:value.slice(key[0].length).replace(answerLabel,"")});
        continue;
      }
      const heading=/^(?:[一二三四五六]、\s*)?(单选题|多选题|判断题|自评题)\s*[:：]?$/.exec(value);
      if (heading) {
        if (line.attachment) storageError(line.location+"的题图归属无法确认。");
        sectionType=textTypes[heading[1]];current=null;continue;
      }
      const start=textLabel(value);
      if (start) {add(textNumberKey(start[1] ?? start[2] ?? start[3]),line,value.slice(start[0].length));continue;}
      if (!current) {
        if (line.attachment) storageError(line.location+"的题图缺少可确认的题号归属。");
        if (value) add("pending-"+(drafts.length+1),line,value,"题目边界不清，请对照原文。");
        continue;
      }
      current.sourceLines.push(line);
      if (line.review && !current.problem) current.problem=line.review;
      const choice=textOption.exec(value);
      const stemLine=current.part==="stem" && !choice && !answerLabel.test(value) && !explanationLabel.test(value);
      if (line.attachment) {
        if (!stemLine) storageError(line.location+"的图片须放在题干。");
        if (current.attachment) storageError(line.location+"每题只支持一张图片。");
        current.attachment=line.attachment;
      } else if (current.attachment && stemLine && value)
        storageError(line.location+"的图片须位于题干末尾。");
      if (choice && !["answer","explanation"].includes(current.part)) {
        const key=choice[1].normalize("NFKC").toUpperCase();
        if (key!==internalIds[current.options.length]) current.problem="选项字母重复、缺号或顺序不明，请核对。";
        current.part="option";
        current.options.push([value.slice(choice[0].length)]);
      } else if (answerLabel.test(value)) {
        current.part="answer";
        current.answers.push(value.replace(answerLabel,""));
      } else if (explanationLabel.test(value)) {
        if (current.explanation.length) current.problem="同一题含多处解析标记，请核对。";
        current.part="explanation";
        current.explanation.push(value.replace(explanationLabel,""));
      } else if (current.part==="option") current.options.at(-1).push(value);
      else if (current.part==="explanation") current.explanation.push(value);
      else if (current.part==="answer" && value) {
        current.problem="答案后有无法归属的文字，请核对题目边界。";
        current.answers[current.answers.length-1]+="\n"+value;
      } else if (current.part==="stem") current.stem.push(value);
    }
    for (const item of separate) {
      const candidates=keys.get(item.id) ?? [];
      if (candidates.length!==1) {
        add("pending-"+(drafts.length+1),item.line,item.line.text,"答案汇总无法唯一匹配题号。");
      } else {
        candidates[0].sourceLines.push(item.line);
        candidates[0].answers.push(item.answer);
        if (item.line.review && !candidates[0].problem) candidates[0].problem=item.line.review;
      }
    }
    if (!drafts.length || drafts.length>maxInternalQuestions) storageError("每批需要 1–200 道可审核的题。");
    const rows=drafts.map(entry=>{
      const values=entry.answers.filter(value=>value.trim());
      const parsed=values.map(value=>textAnswer(value,entry.type,entry.options.length && entry.type!=="judgment"));
      const first=parsed[0];
      const compareAnswer=mark=>serial([mark?.kind,Array.isArray(mark?.answer) ? [...mark.answer].sort() : mark?.answer]);
      const conflict=first && parsed.some(mark=>!mark || compareAnswer(mark)!==compareAnswer(first));
      let problem=entry.problem;
      if (conflict) problem=problem || "同题答案不一致，请对照全部原文。";
      if (entry.type && first && entry.type!==first.kind) problem=problem || "题型与答案冲突，请核对。";
      const kind=entry.type || first?.kind || "single";
      if (!problem && !first) problem=values.length ? "答案无法明确识别，请核对。" : "缺少明确答案，请核对原文。";
      const draft={id:entry.id,prompt:entry.stem.join("\n").trim(),type:kind,
        answer:!conflict && first ? first.answer : values.join(" / ")};
      if (entry.options.length || !["judgment","self"].includes(kind))
        draft.options=entry.options.map(parts=>parts.join("\n").trim());
      const explanation=entry.explanation.join("\n").trim();
      if (explanation) draft.explanation=explanation;
      const original=entry.sourceLines.map(line=>line.text).join("\n");
      const location=format==="pdf" ? [...new Set(entry.sourceLines.map(line=>line.location))].join("；") :
        entry.sourceLines[0].location+(entry.sourceLines.length>1 ? " 至 "+entry.sourceLines.at(-1).location : "");
      if (original.length>6000 || location.length>1500) problem=problem || "本题原文或定位超出上限，请缩小范围后重新分题。";
      draft.origin={format,location,text:original};
      return {location:entry.sourceLines[0].location,original,draft,problem,...(entry.attachment ? {attachment:entry.attachment} : {})};
    });
    return initializeImportReview({source,rows,editableBatch:true});
  }
