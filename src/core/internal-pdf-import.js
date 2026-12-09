function pdfPageLines(page,content) {
    const [left,bottom,right,top]=page.view;
    const width=right-left, height=top-bottom;
    const location="PDF 第 "+page.pageNumber+" 页";
    if (page.rotate!==0 || !Number.isFinite(width) || !Number.isFinite(height) || width<=0 || height<=0)
      storageError(location+"是旋转页或版式异常。");
    const items=[];
    for (const item of content.items) {
      if (!item.str?.trim()) continue;
      const [a,b,c,d,x,y]=item.transform;
      if (![a,b,c,d,x,y,item.width].every(Number.isFinite) || a<=0 || d<=0 ||
          Math.abs(b)>0.02 || Math.abs(c)>0.02 || item.dir==="rtl" ||
          /[\uFFFD\u0000\uE000-\uF8FF\u2070-\u209F∑∫√]/.test(item.str))
        storageError(location+"含无法可靠还原的字形、公式或竖排文字。");
      if (x<left-2 || x+item.width>right+2 || y<bottom-2 || y>top+2)
        storageError(location+"文字超出页面，无法可靠恢复。");
      items.push({text:item.str,x,y,width:item.width,em:d});
    }
    if (!items.length) storageError(location+"没有可提取的文字，可能是空页或扫描页。");
    if (items.length>6000) storageError(location+"文本对象过多。");
    items.sort((a,b)=>b.y-a.y || a.x-b.x);
    const rows=[];
    for (const item of items) {
      const recent=rows.at(-1);
      if (recent && Math.abs(recent.y-item.y)<=1.5) recent.parts.push(item);
      else {
        if (recent && recent.y-item.y<Math.max(recent.parts[0].em,item.em)*0.55)
          storageError(location+"存在叠行、上下标或复杂公式。");
        rows.push({y:item.y,parts:[item]});
      }
    }
    return rows.map(row=>{
      const parts=row.parts.sort((a,b)=>a.x-b.x);
      const first=parts[0];
      let text="",end=first.x;
      for (const part of parts) {
        const gap=part.x-end;
        if (gap>width*0.20 || gap < -2 || part.em/first.em>1.35 || first.em/part.em>1.35)
          storageError(location+"可能是多栏、重叠文字或复杂版式。");
        if (gap>Math.max(2.2,part.em*0.24) && text && !/\s$/.test(text) && !/^\s/.test(part.text)) text+=" ";
        text+=part.text;
        end=Math.max(end,part.x+part.width);
      }
      return {text:text.trim(),page:page.pageNumber,x:first.x-left,y:row.y-bottom,width,height};
    });
  }

  function pdfQuestionLines(pages) {
    const seen=new Set(), headers=new Map(), numbered=[];
    const counter=/^(?:第\s*(\d+)\s*(?:(?:\/|共)\s*(\d+)\s*)?页|Page\s+(\d+)(?:\s*(?:of|\/)\s*(\d+))?)$/i;
    const edge=line=>line.y<=line.height*.12 || line.y>=line.height*.88;
    for (const page of pages) {
      const signature=serial(page.filter(line=>!(edge(line)&&counter.test(line.text))).map(line=>line.text));
      if (seen.has(signature)) storageError("PDF 存在重复页，请核对原件。");
      seen.add(signature);
      const counters=page.filter(line=>edge(line)&&counter.test(line.text));
      if (counters.length>1) storageError("PDF 同页有多个页码，无法核对顺序。");
      if (counters.length) {
        const match=counter.exec(counters[0].text);
        numbered.push({physical:page[0].page,number:Number(match[1] ?? match[3]),total:Number(match[2] ?? match[4] ?? 0)});
      }
      for (const line of page.filter(line=>edge(line)&&/^(?:页眉|页脚)\s*[:：]/.test(line.text))) {
        if (!headers.has(line.text)) headers.set(line.text,new Set());
        headers.get(line.text).add(line.page);
      }
    }
    if (numbered.length && (numbered.length!==pages.length || numbered.some(item=>item.number!==item.physical || (item.total && item.total!==pages.length))))
      storageError("PDF 页码不连续或与标注总页数不同，可能缺页。");
    const result=[];
    for (const page of pages) {
      const lines=page.filter(line=>!(edge(line) && (counter.test(line.text) || (headers.get(line.text)?.size ?? 0)>1)));
      if (!lines.length) storageError("PDF 第 "+page[0].page+" 页去除页眉页脚后没有正文。");
      const margin=Math.min(...lines.map(line=>line.x));
      if (lines.some(line=>line.x-margin>Math.max(28,line.width*.085) ||
          (textLabel(line.text) && line.x-margin>Math.max(13,line.width*.035))))
        storageError("PDF 第 "+page[0].page+" 页可能有多栏或无法核对的缩进。");
      for (const line of lines) {
        const structure=textLabel(line.text) || textOption.test(line.text) || answerLabel.test(line.text) || explanationLabel.test(line.text) ||
          /^(?:参考答案|答案汇总|Answer\s*Key)\s*[:：]?$/i.test(line.text);
        const nearEdge=edge(line) && !structure;
        result.push({text:line.text,location:"第 "+line.page+" 页 (x="+Math.round(line.x)+", y="+Math.round(line.y)+")",
          review:nearEdge ? "页边文字归属不明，请对照原文核对并删除无关内容。" : ""});
      }
    }
    return result;
  }

  async function readPdfReview(file,signal) {
    const pdf=globalThis.tikuPdfInternal;
    const workerSource=document.querySelector("#internal-pdf-worker");
    if (!pdf || !workerSource) storageError("当前 WebView 无法加载离线 PDF 工具。");
    let data;
    try {data=await fileBytes(file,maxInternalFile);}
    catch {storageError("PDF 文件须不超过 512 KB。");}
    if (!new TextDecoder().decode(data.subarray(0,8)).startsWith("%PDF-"))
      storageError("PDF 文件头损坏或格式不符。");
    signal?.throwIfAborted();
    const url=URL.createObjectURL(new Blob([workerSource.textContent],{type:"text/javascript"}));
    let worker, task, timeout, onAbort;
    const blockedOps=new Set(Object.entries(pdf.OPS).filter(([name])=>
      /^(?:paint|fill|eoFill|stroke|closeStroke|constructPath|shadingFill|rawFillPath)/i.test(name)).map(([,value])=>value));
    try {
      worker=new Worker(url);
      const deadline=new Promise((_,reject)=>{
        onAbort=()=>reject(new DOMException("PDF 解析已取消。","AbortError"));
        signal?.addEventListener("abort",onAbort,{once:true});
        timeout=setTimeout(()=>reject(Error("PDF 解析超时，当前工作区未修改。")),12000);
        worker.addEventListener("error",()=>reject(Error("离线 PDF 工作进程无法启动。")),{once:true});
      });
      const extract=async()=>{
        const port=pdf.PDFWorker.create({port:worker});
        task=pdf.getDocument({data,worker:port,stopAtErrors:true,maxImageSize:1000000,
          canvasMaxAreaInBytes:4000000,useWasm:false,isEvalSupported:false,useSystemFonts:false,disableFontFace:true,useWorkerFetch:false});
        const doc=await Promise.race([task.promise,new Promise((_,reject)=>{
          task.onPassword=()=>reject(Error("PDF 已加密或需要密码。请用有权使用的未加密文本 PDF。"));
        })]);
        if (!doc.numPages || doc.numPages>24) storageError("PDF 每批最多 24 页。");
        const metadata=await doc.getMetadata();
        if (metadata.info?.EncryptFilterName || (await doc.getPermissions())!==null)
          storageError("PDF 已加密或带访问限制，请使用有权使用的未加密文本 PDF。");
        if ((await doc.getOptionalContentConfig()).getOrder()) storageError("PDF 含可隐藏内容的图层。");
        const pages=[];
        for(let i=1;i<=doc.numPages;i++){
          const page=await doc.getPage(i);
          let operators;
          try {operators=await page.getOperatorList();}
          catch {storageError("PDF 第 "+i+" 页有损坏或无法保留的图像、字体或版式。");}
          const obscured=operators.fnArray.some((op,index)=>{
            if ([pdf.OPS.setGState,pdf.OPS.setFillTransparent,pdf.OPS.setStrokeTransparent].includes(op)) return true;
            const value=operators.argsArray[index]?.[0];
            if (op===pdf.OPS.setTextRenderingMode) return ![0,1,2].includes(value);
            if ([pdf.OPS.setFillRGBColor,pdf.OPS.setStrokeRGBColor].includes(op) && /^#[a-fA-F0-9]{6}$/.test(value ?? ""))
              return [1,3,5].every(offset=>Number.parseInt(value.slice(offset,offset+2),16)>=240);
            return false;
          });
          if (obscured || operators.fnArray.some(op=>blockedOps.has(op)) || (await page.getAnnotations()).length)
            storageError("PDF 第 "+i+" 页含图像、绘图、批注或复杂版式，当前无法完整保留。");
          pages.push(pdfPageLines(page,await page.getTextContent()));
          page.cleanup();
        }
        const lines=pdfQuestionLines(pages);
        if (encoder.encode(lines.map(line=>line.text).join("\n")).length>128*1024)
          storageError("PDF 提取文字超出 128 KB。");
        return parseQuestionText(file.name.replace(/\.pdf$/i,""),lines,"pdf");
      };
      return await Promise.race([extract(),deadline]);
    } catch(error) {
      if (/^PDF |^离线 PDF |^请|^每批/.test(error?.message ?? "")) throw error;
      storageError("PDF 损坏或解析失败，当前工作区未修改。");
    } finally {
      clearTimeout(timeout);
      if (onAbort) signal?.removeEventListener("abort",onAbort);
      if (task) void task.destroy().catch(()=>{});
      worker?.terminate();
      URL.revokeObjectURL(url);
    }
  }
