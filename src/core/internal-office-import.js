const officeWordNs="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const officeSheetNs="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const officeRelNs="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRelNs="http://schemas.openxmlformats.org/package/2006/relationships";
  const officeChildren=(el,ns,name)=>Array.from(el.children).filter(child=>child.namespaceURI===ns && child.localName===name);
  const officeFirst=(el,ns,name)=>officeChildren(el,ns,name)[0];
  const officeHas=(el,names)=>names.some(name=>el.getElementsByTagNameNS("*",name).length>0);

  function officeLinks(root) {
    if (root.localName!=="Relationships" || root.namespaceURI!==packageRelNs)
      storageError("文档关系部件无效。");
    const links=new Map();
    for (const item of officeChildren(root,packageRelNs,"Relationship")) {
      const id=item.getAttribute("Id"), type=item.getAttribute("Type"), target=item.getAttribute("Target");
      if (!id || !type || !target || links.has(id)) storageError("文档关系部件无效。");
      links.set(id,{type,target,external:item.hasAttribute("TargetMode") && item.getAttribute("TargetMode")!=="Internal"});
    }
    return links;
  }

  function officeMerge(batches) {
    if (!batches.length) storageError("文档没有可审核的题目表。");
    const source=batches[0].source;
    if (batches.some(batch=>batch.source!==source)) storageError("同一文件的表格请填写相同的 source。");
    const rows=batches.flatMap(batch=>batch.rows);
    if (rows.length>maxInternalQuestions) storageError("每批最多 200 道题。");
    return {source,rows};
  }

  async function validateWordDefaults(zip,links,richLayout) {
    const w=officeWordNs;
    const styleLinks=[...links.values()].filter(link=>link.type===officeRelNs+"/styles");
    if (!styleLinks.length) return;
    if (styleLinks.length!==1 || styleLinks[0].external || !["styles.xml","/word/styles.xml"].includes(styleLinks[0].target))
      storageError("Word 样式位置不受支持。");
    const styles=await zip.xml("word/styles.xml");
    if (styles.namespaceURI!==w || styles.localName!=="styles") storageError("Word 样式结构无效。");
    const definitions=officeChildren(styles,w,"style");
    const byId=new Map(definitions.map(s=>[s.getAttributeNS(w,"styleId"),s]));
    if (byId.size!==definitions.length) storageError("Word 样式重复，无法核对继承格式。");
    const blocked=["vertAlign","position","vanish","webHidden","specVanish","strike","dstrike","numPr","pStyle","rStyle","tblStyle"];
    const defaults=officeChildren(styles,w,"docDefaults");
    const checkLayout=node=>{
      const fixed=richLayout && fixedWordLayout(node);
      if (fixed) storageError("Word 默认样式使用"+fixed+"，可能裁切题图或公式。");
    };
    for (const node of defaults) checkLayout(node);
    if (defaults.some(node=>officeHas(node,blocked))) storageError("Word 默认样式含无法保留的格式。");
    for(const initial of definitions.filter(s=>["1","true"].includes(s.getAttributeNS(w,"default")))) {
      const seen=new Set();
      let style=initial;
      while(style) {
        if (seen.has(style) || officeHas(style,blocked)) storageError("Word 默认样式含无法保留的继承格式。");
        seen.add(style);
        checkLayout(style);
        const base=officeFirst(style,w,"basedOn")?.getAttributeNS(w,"val");
        style=base ? byId.get(base) : null;
        if (base && !style) storageError("Word 默认样式的来源无法核对。");
      }
    }
  }

  async function wordBankRows(zip,fileName) {
    const w=officeWordNs, doc=await zip.xml("word/document.xml"), body=officeFirst(doc,w,"body");
    if (doc.namespaceURI!==w || doc.localName!=="document" || officeChildren(doc,w,"body").length!==1)
      storageError("Word 正文结构无效。");
    if (officeHas(body,["headerReference","footerReference"])) storageError("Word 含页眉或页脚。为避免漏掉关键文字或图片，请使用题库模板。");
    const links=zip.has("word/_rels/document.xml.rels") ? officeLinks(await zip.xml("word/_rels/document.xml.rels")) : new Map();
    await validateWordDefaults(zip,links,officeHas(body,["drawing","vertAlign","oMath"]));
    const content=[...body.children].filter(node=>node.namespaceURI!==w || node.localName!=="sectPr");
    if (!content.some(node=>node.namespaceURI===w && node.localName==="tbl"))
      return wordParagraphBank(zip,content,links,fileName);
    const tables=[], pendingPictures=[];
    for (const block of body.children) {
      if (block.namespaceURI!==w) storageError("Word 含当前版本不支持的正文结构。");
      if (block.localName==="sectPr") continue;
      if (block.localName==="p" && !block.textContent.trim() && !officeHas(block,["drawing","pict","object","oMath","oMathPara","footnoteReference","endnoteReference","fldChar","instrText","sym"])) continue;
      if (block.localName!=="tbl") storageError("Word 文档混排正文段落与表格，请拆成独立的段落题库和模板表格分别导入。");
      const label="表格 "+(tables.length+1);
      if (officeHas(block,["pict","object","oMathPara","vanish","gridSpan","vMerge","hMerge","gridBefore","gridAfter","ins","del","sdt","moveFrom","moveTo","rStyle","pStyle","tblStyle","numPr","webHidden","position","specVanish","strike","dstrike",
        "cellDel","cellIns","cellMerge","pPrChange","rPrChange","tcPrChange","trPrChange","tblPrChange","tblGridChange","sectPrChange",
        "moveFromRangeStart","moveToRangeStart","moveFromRangeEnd","moveToRangeEnd"]) ||
          block.getElementsByTagNameNS(w,"tbl").length ||
          [...block.getElementsByTagNameNS(w,"vertAlign")].some(node=>node.parentElement?.localName!=="rPr" || node.parentElement?.parentElement?.localName!=="r"))
        storageError(label+"含图片、公式、修订或合并结构。为保留原题，当前批次未导入。");
      const records=[];
      for (const row of block.children) {
        if (row.namespaceURI===w && ["tblPr","tblGrid"].includes(row.localName)) continue;
        if (row.namespaceURI!==w || row.localName!=="tr") storageError(label+"含不支持的表格行。");
        const location=label+" · 第 "+(records.length+1)+" 行";
        const values=[];
        let drawing, rich=false;
        for (const cell of row.children) {
          if (cell.namespaceURI===w && ["trPr","tblPrEx"].includes(cell.localName)) continue;
          if (cell.namespaceURI!==w || cell.localName!=="tc") storageError(location+"含不支持的单元格。");
          const column=values.length, field=records[0]?.values[column]?.trim();
          const part=readWordCell(cell,location+" · 第 "+(column+1)+" 列",field);
          values.push(part.text);
          rich ||= part.rich;
          if (part.picture) drawing={node:part.picture,cell:String.fromCharCode(65+column)+(records.length+1)};
          if (values.length>13) storageError(location+"列数超限。");
        }
        const fixed=(rich || drawing) && fixedWordLayout(row);
        if (fixed) storageError(location+"使用"+fixed+"，可能裁切题图或公式。请使用最小值或自动格式。");
        records.push({values,location,rich,drawing,original:values.map((value,index)=>(index+1)+". "+value).join("\n")});
        if (records.length>maxInternalQuestions+1) storageError(label+"题量超限。");
      }
      const batch=tabularBankRows(records,"DOCX");
      batch.rows.forEach((row,index)=>{
        const {drawing,rich}=records[index+1];
        if (rich || drawing) row.draft.origin={format:"text",location:"Word "+row.location+(drawing ? " · "+drawing.cell : ""),text:row.original};
        if (drawing) pendingPictures.push({row,drawing});
      });
      tables.push(batch);
    }
    const merged=officeMerge(tables);
    const budget={anchors:20,bytes:256*1024,decoded:new Map()};
    for (const {row,drawing} of pendingPictures)
      row.media={...await bindWordPicture(zip,drawing.node,row.draft.origin.location,links,budget),cell:drawing.cell};
    return merged;
  }

  function officeSheetString(node,location) {
    const x=officeSheetNs;
    if (/_x[0-9a-f]{4}_/i.test(node.textContent)) storageError(location+"含当前版本不支持的 Excel 文本转义。");
    if (officeHas(node,["rPr","rPh","phoneticPr"])) storageError(location+"含无法保留的富文本格式。");
    const parts=Array.from(node.children);
    if (!parts.length) return "";
    if (parts.length===1 && parts[0].namespaceURI===x && parts[0].localName==="t" && !parts[0].children.length)
      return parts[0].textContent;
    return parts.map(part=>{
      const t=part.firstElementChild;
      if (part.namespaceURI!==x || part.localName!=="r" || part.children.length!==1 ||
          t.namespaceURI!==x || t.localName!=="t" || t.children.length)
        storageError(location+"的文本格式不受支持。");
      return t.textContent;
    }).join("");
  }

  const officeSheetDrawingNs="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
  const officeDrawingNs="http://schemas.openxmlformats.org/drawingml/2006/main";
  const maxInternalImagePixels=1024*1024;
  const maxInternalImageBytes=64*1024;

  function excelMediaPart(link, type, folder, suffix, subject="图片") {
    if (link?.external) storageError("Excel "+subject+"含外部引用。");
    if (!link || link.type!==officeRelNs+"/"+type) storageError("Excel 缺少"+subject+"关系。");
    const prefix=link.target.startsWith("/xl/") ? "/xl/" : "../";
    const relative=link.target.startsWith(prefix) ? link.target.slice(prefix.length) : "";
    const [parent,name,...rest]=relative.split("/");
    if (rest.length || parent!==folder || !/^[A-Za-z0-9_.-]+$/.test(name ?? "") || !name.endsWith(suffix))
      storageError("Excel "+subject+"部件位置或类型不受支持。");
    return "xl/"+relative;
  }

  function excelMediaRels(part) {
    const at=part.lastIndexOf("/");
    return part.slice(0,at+1)+"_rels/"+part.slice(at+1)+".rels";
  }

  async function inspectedOfficePng(bytes,cell) {
    const bad=()=>storageError(cell+" 的 PNG 图片损坏。");
    if (bytes.length<45 || ![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((b,index)=>bytes[index]===b)) bad();
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const width=view.getUint32(16), height=view.getUint32(20);
    if (!width || !height) bad();
    if (width>2048 || height>2048 || width*height>maxInternalImagePixels)
      storageError(cell+" 的图片像素超限。");
    let offset=8, ended=false, chunks=0, hasImage=false;
    while (offset+12<=bytes.length && ++chunks<=256) {
      const size=view.getUint32(offset), kind=view.getUint32(offset+4);
      if (size>bytes.length-offset-12) bad();
      // Disallow animated PNG so the verified dimensions also bound decoding work.
      if ([0x6163544c,0x6663544c,0x66644154].includes(kind)) storageError(cell+" 只支持静态 PNG 图片。");
      offset+=size+12;
      if (kind===0x49444154) hasImage=true;
      if (kind===0x49454e44) {ended=size===0 && offset===bytes.length;break;}
    }
    if (!ended || !hasImage) bad();
    let bitmap;
    try {
      bitmap=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
      if (bitmap.width!==width || bitmap.height!==height) bad();
    } catch {bad();}
    finally {bitmap?.close();}
    const digest=await crypto.subtle.digest("SHA-256",bytes);
    const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    return {id,width,height,byteLength:bytes.length,mime:"image/png",content:btoa(String.fromCharCode(...bytes))};
  }

  async function bindExcelQuestionPictures(zip,part,ws,records,rows,budget,rightmost) {
    const ref=officeChildren(ws,officeSheetNs,"drawing");
    if (!ws.getElementsByTagNameNS("*","drawing").length) return;
    if (ref.length!==1 || ws.getElementsByTagNameNS("*","drawing").length!==1)
      storageError("Excel 图片所在工作表无法确认。");
    const sheetLinks=officeLinks(await zip.xml(excelMediaRels(part)));
    const drawing=excelMediaPart(sheetLinks.get(ref[0].getAttributeNS(officeRelNs,"id")),"drawing","drawings",".xml");
    const root=await zip.xml(drawing), ns=officeSheetDrawingNs;
    if (root.localName!=="wsDr" || root.namespaceURI!==ns || !root.children.length || root.children.length>budget.anchors)
      storageError("Excel 图片结构无效或数量超限。");
    budget.anchors-=root.children.length;
    const media=officeLinks(await zip.xml(excelMediaRels(drawing)));
    const column=records[0].values.findIndex(key=>key.trim()==="prompt");
    const byIndex=new Map(records.slice(1).map((record,i)=>[Number(record.rowNumber),{record,row:rows[i]}]));
    for (const anchor of root.children) {
      const pics=officeChildren(anchor,ns,"pic"), points=officeChildren(anchor,ns,"from");
      if (anchor.namespaceURI!==ns || anchor.localName!=="oneCellAnchor" || pics.length!==1 || points.length!==1 ||
          [...anchor.children].some(el=>el.namespaceURI!==ns || !["pic","from","ext","clientData"].includes(el.localName)))
        storageError("Excel 图片位置跨单元格或对象类型无法确认。");
      const point=points[0];
      const coordinate=name=>{
        const field=officeChildren(point,ns,name);
        if (field.length!==1 || field[0].children.length || !/^\d{1,7}$/.test(field[0].textContent))
          storageError("Excel 图片的单元格位置无法确认。");
        return Number(field[0].textContent);
      };
      if (point.children.length!==4 || coordinate("colOff") || coordinate("rowOff"))
        storageError("Excel 图片的锚点存在偏移，无法确认题目归属。");
      const size=officeChildren(anchor,ns,"ext");
      if (size.length!==1 || size[0].children.length || ["cx","cy"].some(axis=>{
        const value=size[0].getAttribute(axis) ?? "";
        return !/^[1-9]\d{0,7}$/.test(value) || Number(value)>2048*9525;
      })) storageError("Excel 图片的锚点尺寸无效或超限。");
      const col=coordinate("col"), number=coordinate("row")+1;
      if (col!==column) storageError("Excel 图片必须定位到题干列。");
      if (rightmost && column!==records[0].values.length-1)
        storageError("Excel "+records[0].location+" 图片题模板需将题干列 prompt 放到最右侧，避免图片覆盖选项或答案。");
      const target=byIndex.get(number), cell=String.fromCharCode(65+col)+number;
      if (!target) storageError("Excel "+cell+" 图片未锚定到题目行。");
      const {row,record}=target;
      const frameWidth=Number(size[0].getAttribute("cx")), frameHeight=Number(size[0].getAttribute("cy"));
      if (number<Number(records.at(-1).rowNumber)) {
        const height=record.rowHeight ?? officeFirst(ws,officeSheetNs,"sheetFormatPr")?.getAttribute("defaultRowHeight");
        if (!/^\d+(?:\.\d+)?$/.test(height ?? "") || frameHeight>Number(height)*12700)
          storageError("Excel "+cell+" 图片越过题目行。请增高该行或缩小图框。");
      }
      if (row.media) storageError("Excel "+cell+" 的题目有多张图片，当前无法保真。");
      const picture=pics[0];
      const properties=picture.getElementsByTagNameNS(ns,"cNvPr");
      if (properties.length!==1 || (properties[0].hasAttribute("hidden") && !["0","false"].includes(properties[0].getAttribute("hidden"))))
        storageError("Excel 图片隐藏状态无法保留。");
      const fill=officeChildren(picture,ns,"blipFill");
      const stretch=fill.length===1 ? officeChildren(fill[0],officeDrawingNs,"stretch") : [];
      const rect=stretch.length===1 ? officeChildren(stretch[0],officeDrawingNs,"fillRect") : [];
      const hasFillAttributes=element=>[...element.attributes].some(a=>a.namespaceURI!=="http://www.w3.org/2000/xmlns/");
      if (rect.length!==1 || stretch[0].children.length!==1 || rect[0].children.length ||
          fill[0].children.length!==2 || [fill[0],stretch[0],rect[0]].some(hasFillAttributes))
        storageError("Excel 图片填充方式无法原样保留。");
      const shape=officeChildren(picture,ns,"spPr");
      const geometry=shape.length===1 ? officeChildren(shape[0],officeDrawingNs,"prstGeom") : [];
      if (geometry.length!==1 || shape[0].children.length!==1 || geometry[0].getAttribute("prst")!=="rect" ||
          [...geometry[0].children].some(el=>el.namespaceURI!==officeDrawingNs || el.localName!=="avLst" || el.children.length))
        storageError("Excel 图片含变换或超出支持范围的形状。");
      const blips=picture.getElementsByTagNameNS(officeDrawingNs,"blip");
      if (blips.length!==1 || blips[0].children.length || blips[0].hasAttributeNS(officeRelNs,"link") ||
          officeHas(picture,["srcRect","hlinkClick","hlinkHover","extLst","alphaModFix","tile"]))
        storageError("Excel 图片有无法保留的裁剪、链接或特殊效果。");
      const png=excelMediaPart(media.get(blips[0].getAttributeNS(officeRelNs,"embed")),"image","media",".png");
      let inspected=budget.decoded.get(png);
      if (!inspected) {
        inspected=await inspectedOfficePng(await zip.bytes(png,Math.min(maxInternalImageBytes,budget.bytes)),cell);
        budget.bytes-=inspected.byteLength;
        budget.decoded.set(png,inspected);
      }
      if (frameWidth*inspected.height!==frameHeight*inspected.width)
        storageError("Excel "+cell+" 图片的图框改变了纵横比例。");
      row.media={...inspected,cell};
    }
  }

  async function excelDisplayStyles(zip,links) {
    const x=officeSheetNs;
    const related=[...links.values()].filter(link=>link.type===officeRelNs+"/styles");
    if (!related.length && !zip.has("xl/styles.xml")) return {differential:[],tableStyles:[]};
    if (related.length!==1 || related[0].external || !["styles.xml","/xl/styles.xml"].includes(related[0].target))
      storageError("Excel 工作簿的样式来源无法核对。");
    const styles=await zip.xml("xl/styles.xml");
    if (styles.namespaceURI!==x || styles.localName!=="styleSheet" ||
        ["numFmts","cellStyleXfs","cellXfs","dxfs"].some(name=>officeChildren(styles,x,name).length>1))
      storageError("Excel 工作簿的样式结构无效。");
    const entries=name=>{
      const group=officeFirst(styles,x,name);
      return group ? [...group.children] : [];
    };
    const cell=entries("cellXfs")[0];
    if (!cell || cell.namespaceURI!==x || cell.localName!=="xf") storageError("Excel 默认单元格样式缺失。");
    const ref=cell.getAttribute("xfId"), base=ref===null ? undefined : entries("cellStyleXfs")[Number(ref)];
    if (ref!==null && (!/^(0|[1-9][0-9]*)$/.test(ref) ||
        base?.namespaceURI!==x || base.localName!=="xf"))
      storageError("Excel 默认单元格样式的继承位置无效。");
    const numberFormat=cell.getAttribute("numFmtId") ?? base?.getAttribute("numFmtId") ?? "0";
    if (!["0","49"].includes(numberFormat) ||
        entries("numFmts").some(item=>item.getAttribute("numFmtId")===numberFormat))
      storageError("Excel 默认显示格式可能改变题目或答案。请核对显示内容，再在常规或文本格式的模板中填写。");
    return {differential:entries("dxfs"),tableStyles:entries("tableStyles"),
      defaultTableStyle:officeFirst(styles,x,"tableStyles")?.getAttribute("defaultTableStyle")};
  }

  function excelDxfChangesDisplay(styles,index) {
    const style=styles.differential[Number(index)];
    return !/^(0|[1-9][0-9]*)$/.test(index) || style?.namespaceURI!==officeSheetNs || style.localName!=="dxf" ||
      officeHas(style,["numFmt"]);
  }

  async function verifyExcelTableDisplay(zip,part,ws,styles,label) {
    const x=officeSheetNs, parts=officeChildren(ws,x,"tableParts");
    if (!parts.length) return;
    const problem=()=>storageError("Excel 工作表「"+label+"」的表格显示格式无法核对。请核对题目和答案，再用普通区域导入。");
    if (parts.length!==1 || !parts[0].children.length) problem();
    const links=officeLinks(await zip.xml(excelMediaRels(part)));
    for (const ref of parts[0].children) {
      if (ref.namespaceURI!==x || ref.localName!=="tablePart") problem();
      const table=await zip.xml(excelMediaPart(links.get(ref.getAttributeNS(officeRelNs,"id")),"table","tables",".xml","表格"));
      if (table.namespaceURI!==x || table.localName!=="table" || officeHas(table,["extLst","calculatedColumnFormula"])) problem();
      const columns=officeFirst(table,x,"tableColumns");
      if (!columns || officeChildren(table,x,"tableColumns").length!==1 ||
          [...columns.children].some(col=>col.namespaceURI!==x || col.localName!=="tableColumn")) problem();
      for (const elem of [table,...columns.children]) {
        if ([...elem.attributes].some(attr=>/CellStyle$/.test(attr.localName) ||
            (/DxfId$/.test(attr.localName) && excelDxfChangesDisplay(styles,attr.value)))) problem();
      }
      const name=officeFirst(table,x,"tableStyleInfo")?.getAttribute("name") ?? styles.defaultTableStyle;
      for (const style of styles.tableStyles.filter(item=>item.getAttribute("name")===name)) {
        if (officeChildren(style,x,"tableStyleElement").some(item=>excelDxfChangesDisplay(styles,item.getAttribute("dxfId")))) problem();
      }
    }
  }

  async function excelBankRows(zip, checkMedia, rightmost) {
    const x=officeSheetNs;
    const workbook=await zip.xml("xl/workbook.xml");
    if (workbook.namespaceURI!==x || workbook.localName!=="workbook") storageError("Excel 工作簿结构无效。");
    const links=officeLinks(await zip.xml("xl/_rels/workbook.xml.rels"));
    const displayStyles=await excelDisplayStyles(zip,links);
    const list=officeFirst(workbook,x,"sheets");
    const sheets=list ? officeChildren(list,x,"sheet") : [];
    if (officeChildren(workbook,x,"sheets").length!==1 || !sheets.length || sheets.length>20) storageError("Excel 须有 1–20 个题目工作表。");
    const sharedLink=[...links.values()].filter(link=>link.type===officeRelNs+"/sharedStrings");
    if (sharedLink.length>1 || sharedLink.some(link=>link.external || !["sharedStrings.xml","/xl/sharedStrings.xml"].includes(link.target)))
      storageError("Excel 共享文本位置不受支持。");
    const strings=sharedLink.length ? officeChildren(await zip.xml("xl/sharedStrings.xml"),x,"si") : [];
    const tables=[], paths=new Set(), names=new Set(), pictures=[];
    for (const sheet of sheets) {
      const label=sheet.getAttribute("name");
      if (!label || names.has(label) || (sheet.hasAttribute("state") && sheet.getAttribute("state")!=="visible"))
        storageError("Excel 工作表名称或可见状态不受支持。");
      names.add(label);
      const link=links.get(sheet.getAttributeNS(officeRelNs,"id"));
      if (!link || link.external || link.type!==officeRelNs+"/worksheet" ||
          !/^(?:\/xl\/)?worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(link.target))
        storageError("Excel 工作表「"+label+"」的来源不受支持。");
      const part=link.target.startsWith("/") ? link.target.slice(1) : "xl/"+link.target;
      if (paths.has(part.toLowerCase())) storageError("Excel 重复引用了同一工作表。");
      paths.add(part.toLowerCase());
      const ws=await zip.xml(part);
      if (ws.namespaceURI!==x || ws.localName!=="worksheet") storageError("Excel 工作表「"+label+"」结构无效。");
      if ((!checkMedia && officeHas(ws,["drawing"])) || officeHas(ws,["legacyDrawing","legacyDrawingHF","picture","oleObjects","controls","mergeCell","hyperlinks","rPh","extLst"]))
        storageError("Excel 工作表「"+label+"」含图片、对象或合并结构。为保留原题，当前批次未导入。");
      if (Array.from(ws.getElementsByTagNameNS(x,"col")).some(col=>["1","true"].includes(col.getAttribute("hidden"))))
        storageError("Excel 工作表「"+label+"」有隐藏列，请显示所有题库列后再导入。");
      for (const rule of ws.getElementsByTagNameNS(x,"cfRule")) {
        const index=rule.getAttribute("dxfId");
        if (index!==null && excelDxfChangesDisplay(displayStyles,index))
          storageError("Excel 工作表「"+label+"」的条件格式可能改变题目或答案。请核对显示内容，再用普通文本导入。");
      }
      await verifyExcelTableDisplay(zip,part,ws,displayStyles,label);
      const grid=officeFirst(ws,x,"sheetData");
      if (officeChildren(ws,x,"sheetData").length!==1) storageError("Excel 工作表「"+label+"」的数据区域无法确认。");
      const records=[];
      let width=0, last=0;
      for (const row of officeChildren(grid,x,"row")) {
        const index=row.getAttribute("r");
        if (!/^[1-9]\d{0,6}$/.test(index) || Number(index)<=last || ["1","true"].includes(row.getAttribute("hidden")))
          storageError("Excel 工作表「"+label+"」有非标准行号或隐藏行。");
        last=Number(index);
        const location="工作表「"+label+"」 · 第 "+index+" 行";
        const values=[], occupied=new Set();
        for (const cell of officeChildren(row,x,"c")) {
          const address=cell.getAttribute("r") ?? "";
          if (officeHas(cell,["f"])) storageError("工作表「"+label+"」 "+address+" 含公式，需要转成可核对的题目文本。");
          const match=/^([A-M])([1-9]\d*)$/.exec(address);
          if (!match || match[2]!==index || occupied.has(match[1])) storageError(location+"含越界或重复单元格。");
          occupied.add(match[1]);
          const position=match[1].charCodeAt(0)-65;
          const type=cell.getAttribute("t") ?? "n", field=type==="inlineStr" ? "is" : "v";
          if ((cell.hasAttribute("s") && cell.getAttribute("s")!=="0") || cell.children.length>1 || Array.from(cell.children).some(child=>child.namespaceURI!==x || child.localName!==field) ||
              cell.hasAttribute("cm") || cell.hasAttribute("vm"))
            storageError(location+" · "+address+"的数据有歧义，无法确认唯一值。");
          const raw=officeFirst(cell,x,"v")?.textContent;
          let val="";
          if (type==="inlineStr") {
            const node=officeFirst(cell,x,"is");
            if (node) val=officeSheetString(node,address);
          } else if (type==="s" && /^\d+$/.test(raw ?? "") && strings[Number(raw)]) val=officeSheetString(strings[Number(raw)],address);
          else if (type==="b" && ["1","0"].includes(raw)) val=raw==="1" ? "true" : "false";
          else if (type==="n" && raw===undefined) val="";
          else storageError(location+" · "+address+"请另存为文本单元格，防止数字、日期或答案格式变化。");
          values[position]=val;
        }
        if (!values.some(value=>value?.trim())) continue;
        if (!width) width=values.length;
        if (values.length>width) storageError(location+"超过题目表头列数。");
        records.push({location,rowNumber:index,rowHeight:row.getAttribute("ht"),values:Array.from({length:width},(_,i)=>values[i] ?? ""),
          original:Array.from({length:width},(_,i)=>String.fromCharCode(65+i)+index+"："+(values[i] ?? "")).join("\n")});
        if (records.length>maxInternalQuestions+1) storageError(location+"题量超限。");
      }
      const batch=tabularBankRows(records,"XLSX");
      if (checkMedia) pictures.push({part,ws,records,rows:batch.rows});
      tables.push(batch);
    }
    const catalog=officeMerge(tables);
    const budget={anchors:20,bytes:256*1024,decoded:new Map()};
    for (const {part,ws,records,rows} of pictures)
      await bindExcelQuestionPictures(zip,part,ws,records,rows,budget,rightmost);
    return catalog;
  }

  async function readOfficeQuestionBank(file,ext,checkMedia=false,rightmost=false) {
    let bytes;
    try { bytes=await fileBytes(file,maxInternalFile); }
    catch { storageError("Word 或 Excel 文件须小于 512 KB。"); }
    const zip=officeArchive(bytes);
    if (zip.names.some(name=>/vbaproject|activex|embeddings|externallinks/i.test(name)))
      storageError("文档含宏、外部链接部件或嵌入对象，无法完整保留。");
    const roots=[...(officeLinks(await zip.xml("_rels/.rels"))).values()].filter(link=>link.type===officeRelNs+"/officeDocument");
    const expected=ext==="docx" ? "word/document.xml" : "xl/workbook.xml";
    if (roots.length!==1 || roots[0].external || roots[0].target.replace(/^\//,"")!==expected)
      storageError("尝试读取的文件不是支持的 Word 或 Excel 题库。");
    return ext==="docx" ? wordBankRows(zip,file.name) : excelBankRows(zip,checkMedia,rightmost);
  }

