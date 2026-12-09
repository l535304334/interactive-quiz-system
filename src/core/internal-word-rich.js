  const officeWordDrawNs="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
  const officePictureNs="http://schemas.openxmlformats.org/drawingml/2006/picture";
  const officeMathNs="http://schemas.openxmlformats.org/officeDocument/2006/math";

  function fixedWordLayout(node) {
    const w=officeWordNs;
    if ([...node.getElementsByTagNameNS(w,"trHeight")].some(height=>height.getAttributeNS(w,"hRule")==="exact"))
      return "固定行高";
    if ([...node.getElementsByTagNameNS(w,"spacing")].some(spacing=>spacing.getAttributeNS(w,"lineRule")==="exact"))
      return "固定行距";
    return "";
  }

  function wordNumericScript(text, type, location) {
    const source="0123456789+-=()";
    const display=type==="superscript" ? "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾" : "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎";
    const cleaned=text.replaceAll("−","-");
    if (!cleaned || [...cleaned].some(ch=>!source.includes(ch)))
      storageError(location+"的上下标含无法保真的字符。");
    return [...cleaned].map(ch=>display[source.indexOf(ch)]).join("");
  }

  function wordInlineMath(node,location) {
    const ns=officeMathNs;
    const bad=()=>storageError(location+"含无法保真的 Word 公式。当前支持线性公式和单字符底数的数字上下标。");
    const tokens=node=>[...node.children];
    function mathRuns(parent) {
      const runs=tokens(parent);
      if (!runs.length || runs.some(run=>run.localName!=="r" || run.namespaceURI!==ns)) bad();
      const result=runs.map(run=>{
        const words=officeChildren(run,ns,"t");
        if (words.length!==1 || run.children.length!==1 || words[0].children.length) bad();
        return words[0].textContent;
      }).join("");
      if (!/^[\p{L}\p{N}\s+\-=−×÷/().,*·<>≤≥±]+$/u.test(result)) bad();
      return result;
    }
    const result=[];
    for (const item of node.children) {
      if (item.namespaceURI!==ns) bad();
      if (item.localName==="r") {
        const words=officeChildren(item,ns,"t");
        if (words.length!==1 || item.children.length!==1 || words[0].children.length ||
            !/^[\p{L}\p{N}\s+\-=−×÷/().,*·<>≤≥±]+$/u.test(words[0].textContent)) bad();
        result.push(words[0].textContent);
        continue;
      }
      const sub=item.localName==="sSub";
      if (!sub && item.localName!=="sSup") bad();
      const items=officeChildren(item,ns,"e"), exponents=officeChildren(item,ns,sub?"sub":"sup");
      if (item.children.length!==2 || items.length!==1 || exponents.length!==1) bad();
      const base=mathRuns(items[0]);
      if (!/^[A-Za-z0-9]$/.test(base)) bad();
      result.push(base+wordNumericScript(mathRuns(exponents[0]),sub?"subscript":"superscript",location));
    }
    if (!result.length) bad();
    return result.join("");
  }

  function readWordCell(cell,location,field) {
    const w=officeWordNs;
    for (const child of cell.children)
      if (child.namespaceURI!==w || !["tcPr","p"].includes(child.localName)) storageError(location+"包含不支持的 Word 单元格内容。");
    return readWordParagraphContent(officeChildren(cell,w,"p"),location,field);
  }

  function readWordParagraphContent(paragraphs,location,field) {
    const w=officeWordNs;
    const visual=field==="prompt" || /^[A-H]$/.test(field ?? "");
    let picture, rich=false;
    const append=(value,part)=>{
      if (picture && value.trim()) storageError(location+"的图片需放在题干末尾。");
      return part+value;
    };
    const text=paragraphs.map(p=>{
      let value="";
      for (const run of p.children) {
        if (run.namespaceURI===w && run.localName==="pPr") continue;
        if (run.namespaceURI===officeMathNs && run.localName==="oMath" && visual) {
          value=append(wordInlineMath(run,location),value);
          rich=true;
          continue;
        }
        if (run.namespaceURI!==w || run.localName!=="r") storageError(location+"含修订、链接或不支持的 Word 公式和内容。");
        const runProps=officeChildren(run,w,"rPr");
        const vertical=runProps.flatMap(props=>officeChildren(props,w,"vertAlign"));
        if (runProps.length>1 || vertical.length>1 || vertical[0]?.children.length) storageError(location+"的上下标格式无法确认。");
        const type=vertical[0]?.getAttributeNS(w,"val");
        if (vertical.length && (!visual || !["baseline","superscript","subscript"].includes(type)))
          storageError(location+"的上下标格式或所在列不受支持。");
        let runValue="";
        for (const item of run.children) {
          if (item.namespaceURI!==w || !["t","rPr","br","cr","tab","drawing"].includes(item.localName))
            storageError(location+"含不能完整保留的 Word 内容。");
          if (item.localName==="drawing") {
            if (field!=="prompt" || type && type!=="baseline") storageError(location+"的图片须放在题干单元格。");
            if (picture) storageError(location+"每道 Word 题只支持一张行内 PNG 图片。");
            value=append(runValue,value);
            runValue="";
            picture=item;
          }
          if (item.localName==="t") {
            if (item.children.length) storageError(location+"的 Word 文本结构无效。");
            runValue+=item.textContent;
          }
          if (["br","cr"].includes(item.localName)) runValue+="\n";
          if (item.localName==="tab") runValue+="\t";
        }
        if (type==="subscript" || type==="superscript") {
          runValue=wordNumericScript(runValue,type,location);
          rich=true;
        }
        value=append(runValue,value);
      }
      return value;
    }).join("\n");
    return {text,picture,rich};
  }

  const wordTrackedMarkup=["ins","del","sdt","moveFrom","moveTo","cellDel","cellIns","cellMerge",
    "pPrChange","rPrChange","tcPrChange","trPrChange","tblPrChange","tblGridChange","sectPrChange",
    "moveFromRangeStart","moveToRangeStart","moveFromRangeEnd","moveToRangeEnd",
    "customXmlInsRangeStart","customXmlDelRangeStart","numberingChange"];

  function readWordNumbering(zip,links) {
    const w=officeWordNs;
    let root;
    const counters=new Map();
    const val=(el,name)=> {
      const fields=officeChildren(el,w,name);
      return fields.length===1 ? fields[0].getAttributeNS(w,"val") : null;
    };
    return async (paragraph,label)=>{
      const settings=[...paragraph.getElementsByTagNameNS(w,"numPr")];
      if (!settings.length) return "";
      const fail=()=>storageError(label+"的自动编号不是可核对的单层十进制题号。请先转成正文编号。");
      if (settings.length!==1 || settings[0].parentElement!==officeFirst(paragraph,w,"pPr")) fail();
      const config=settings[0], id=val(config,"numId"), level=val(config,"ilvl");
      if (!/^\d{1,9}$/.test(id ?? "") ||
          [...config.children].some(el=>el.namespaceURI!==w || !["numId","ilvl"].includes(el.localName)) ||
          config.children.length!==(level===null ? 1 : 2) || (level!==null && level!=="0")) fail();
      if (id==="0") return "";
      if (!root) {
        const related=[...links.values()].filter(link=>link.type===officeRelNs+"/numbering");
        if (related.length!==1 || related[0].external || !["numbering.xml","/word/numbering.xml"].includes(related[0].target))
          storageError("Word 自动编号没有可核对的本地定义。");
        root=await zip.xml("word/numbering.xml");
        if (root.namespaceURI!==w || root.localName!=="numbering") storageError("Word 编号部件格式无效。");
      }
      let counter=counters.get(id);
      if (!counter) {
        const list=officeChildren(root,w,"num").filter(node=>node.getAttributeNS(w,"numId")===id);
        if (list.length!==1 || list[0].children.length!==1) fail();
        const abstractId=val(list[0],"abstractNumId");
        if (!/^\d{1,9}$/.test(abstractId ?? "")) fail();
        const abstract=officeChildren(root,w,"abstractNum").filter(node=>node.getAttributeNS(w,"abstractNumId")===abstractId);
        if (abstract.length!==1 || val(abstract[0],"multiLevelType")!=="singleLevel" ||
            officeHas(abstract[0],["numStyleLink","styleLink","lvlPicBulletId","lvlRestart","vanish","webHidden","specVanish","strike","dstrike"]) ||
            [...abstract[0].attributes].some(attr=>attr.localName==="restartNumberingAfterBreak" && !["0","false"].includes(attr.value))) fail();
        const levels=officeChildren(abstract[0],w,"lvl");
        if (levels.length!==1 || levels[0].getAttributeNS(w,"ilvl")!=="0" || val(levels[0],"numFmt")!=="decimal") fail();
        const item=levels[0], template=val(item,"lvlText"), start=val(item,"start");
        if (!/^%1[.)、]$/.test(template ?? "") || !/^[1-9]\d{0,8}$/.test(start ?? "") ||
            [...item.children].some(el=>el.namespaceURI!==w || !["start","numFmt","pStyle","lvlText","lvlJc","pPr","rPr","suff"].includes(el.localName)) ||
            officeFirst(item,w,"lvlText")?.hasAttributeNS(w,"null")) fail();
        counter={next:Number(start),delimiter:template.slice(-1)};
        counters.set(id,counter);
      }
      if (counter.next>999999999) fail();
      return (counter.next++)+counter.delimiter+" ";
    };
  }

  async function wordParagraphBank(zip,blocks,links,fileName) {
    const w=officeWordNs;
    if (!blocks.length || blocks.length>6000) storageError("Word 段落数不在支持范围内。");
    const lines=[];
    const pictureLocations=new Map();
    const numberPrefix=readWordNumbering(zip,links);
    let explicitSource, titleAllowed=true, textSize=0;
    for (const [index,paragraph] of blocks.entries()) {
      const number=index+1, label="Word 第 "+number+" 段";
      if (paragraph.namespaceURI!==w || paragraph.localName!=="p")
        storageError(label+"含不能完整保留的 Word 对象。");
      if (officeHas(paragraph,wordTrackedMarkup)) storageError(label+"含尚未处理的修订或内容控件。请核对修订后再导入。");
      if (officeHas(paragraph,["pStyle","rStyle"]))
        storageError(label+"有命名样式，请先转成普通段落，避免丢失自动编号或格式。");
      if (officeHas(paragraph,["vanish","webHidden","specVanish","strike","dstrike","position"]) || [...paragraph.getElementsByTagNameNS(w,"vertAlign")].some(node=>
          node.parentElement?.localName!=="rPr" || node.parentElement?.parentElement?.localName!=="r"))
        storageError(label+"含不能保真的隐藏文字或格式。");
      const result=readWordParagraphContent([paragraph],label,"prompt");
      const fixed=(result.rich || result.picture) && fixedWordLayout(paragraph);
      if (fixed) storageError(label+"使用"+fixed+"，可能裁切题图或公式。");
      if (result.picture) pictureLocations.set(number,{node:result.picture,label});
      const prefix=officeHas(paragraph,["numPr"]) ? await numberPrefix(paragraph,label) : "";
      const numberedLines=(prefix+result.text).split(/\r\n|\n|\r/);
      const title=titleAllowed && !prefix && !result.picture && numberedLines.length===1 && /^(?:题源|Source)\s*[:：]\s*(.*)$/i.exec(result.text.trim());
      if (title) {
        explicitSource=title[1];
        if (!visibleText(explicitSource,80)) storageError(label+"的题源名称须为 1–80 字。");
      } else {
        for (const [lineIndex,text] of numberedLines.entries()) {
          if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/.test(text)) storageError(label+"含乱码或控制字符。");
          textSize+=encoder.encode(text).length+1;
          if (textSize>128*1024) storageError("Word 段落题库的正文不能超过 128 KB。");
          const location=label+(numberedLines.length>1 ? " · 第 "+(lineIndex+1)+" 行" : "");
          lines.push({text,location,attachment:result.picture && lineIndex===numberedLines.length-1 ? number : undefined});
        }
      }
      if (prefix || result.text.trim() || result.picture) titleAllowed=false;
    }
    const source=explicitSource ?? fileName.replace(/\.docx$/i,"");
    const batch=parseQuestionText(source,lines,"text");
    const budget={anchors:20,bytes:256*1024,decoded:new Map()};
    for (const row of batch.rows) {
      if (!row.attachment) continue;
      const {node,label}=pictureLocations.get(row.attachment);
      row.media={...await bindWordPicture(zip,node,label,links,budget),paragraph:row.attachment};
      delete row.attachment;
    }
    return batch;
  }

  function wordDrawingExtent(element,location) {
    if (!element || element.children.length) storageError(location+"的 Word 图片尺寸无法确认。");
    const dimensions=["cx","cy"].map(axis=>element.getAttribute(axis));
    if (dimensions.some(value=>!/^[1-9]\d{0,7}$/.test(value ?? "") || Number(value)>2048*9525))
      storageError(location+"的 Word 图片尺寸无效或超限。");
    return dimensions.map(Number);
  }

  async function bindWordPicture(zip,drawing,location,links,budget) {
    const wp=officeWordDrawNs, a=officeDrawingNs, pic=officePictureNs;
    const fail=()=>storageError(location+"的 Word 图片含无法保留的形状、裁剪或变换。");
    const only=(parent,ns,name)=>{
      const nodes=officeChildren(parent,ns,name);
      if (nodes.length!==1) fail();
      return nodes[0];
    };
    if (drawing.children.length!==1 || officeChildren(drawing,wp,"inline").length!==1)
      storageError(location+"含浮动或不明确的图片；请用嵌入型行内 PNG。");
    if (--budget.anchors<0) storageError("Word 题图数量超限。");
    const inline=drawing.firstElementChild;
    if ([...inline.children].some(node=>node.namespaceURI!==wp && node.namespaceURI!==a ||
        !["extent","effectExtent","docPr","cNvGraphicFramePr","graphic"].includes(node.localName)) ||
        officeHas(inline,["hlinkClick","hlinkHover","extLst"])) fail();
    const effect=officeChildren(inline,wp,"effectExtent");
    if (effect.length>1 || effect.some(node=>node.children.length || wordMeaningfulAttrs(node).some(x=>x.value!=="0"))) fail();
    const dimensions=wordDrawingExtent(only(inline,wp,"extent"),location);
    const hidden=[...officeChildren(inline,wp,"docPr"),...inline.getElementsByTagNameNS(pic,"cNvPr")];
    if (hidden.some(el=>el.hasAttribute("hidden") && !["0","false"].includes(el.getAttribute("hidden")))) fail();
    const graphic=only(inline,a,"graphic"), data=only(graphic,a,"graphicData");
    const picture=only(data,pic,"pic"), fill=only(picture,pic,"blipFill"), shape=only(picture,pic,"spPr");
    if (graphic.children.length!==1 || data.getAttribute("uri")!==pic || data.children.length!==1 ||
        picture.children.length!==3 || officeChildren(picture,pic,"nvPicPr").length!==1 ||
        wordMeaningfulAttrs(picture).length || wordMeaningfulAttrs(fill).length || wordMeaningfulAttrs(shape).length) fail();
    const blip=only(fill,a,"blip"), stretch=only(fill,a,"stretch"), rect=only(stretch,a,"fillRect");
    const crop=officeChildren(fill,a,"srcRect");
    if (blip.children.length || blip.hasAttributeNS(officeRelNs,"link") ||
        stretch.children.length!==1 || rect.children.length || [stretch,rect].some(el=>wordMeaningfulAttrs(el).length) ||
        crop.length>1 || crop.some(el=>el.children.length || wordMeaningfulAttrs(el).some(attr=>attr.value!=="0")) ||
        fill.children.length!==2+crop.length) fail();
    const geometry=only(shape,a,"prstGeom"), xfrm=only(shape,a,"xfrm");
    const offset=only(xfrm,a,"off"), box=wordDrawingExtent(only(xfrm,a,"ext"),location);
    if (geometry.getAttribute("prst")!=="rect" || shape.children.length!==2 ||
        [...geometry.children].some(el=>el.namespaceURI!==a || el.localName!=="avLst" || el.children.length) ||
        wordMeaningfulAttrs(xfrm).length || xfrm.children.length!==2 || offset.children.length ||
        ["x","y"].some(axis=>offset.getAttribute(axis)!=="0") || box.some((size,i)=>size!==dimensions[i])) fail();
    const link=links.get(blip.getAttributeNS(officeRelNs,"embed"));
    if (link?.external) storageError(location+"的 Word 图片引用外部文件。");
    if (!link || link.type!==officeRelNs+"/image") storageError(location+"缺少 Word 内嵌图片关系。");
    const match=/^(?:\/word\/)?(media\/[A-Za-z0-9_.-]+\.png)$/.exec(link.target);
    if (!match) storageError(location+"的 Word 图片部件或格式不受支持。");
    const path="word/"+match[1];
    let asset=budget.decoded.get(path);
    if (!asset) {
      asset=await inspectedOfficePng(await zip.bytes(path,Math.min(maxInternalImageBytes,budget.bytes)),location);
      budget.bytes-=asset.byteLength;
      budget.decoded.set(path,asset);
    }
    if (dimensions[0]*asset.height!==dimensions[1]*asset.width) fail();
    return asset;
  }

  const wordMeaningfulAttrs=element=>[...element.attributes].filter(a=>a.namespaceURI!=="http://www.w3.org/2000/xmlns/");
