function officeArchive(bytes) {
    const data=new Uint8Array(bytes), view=new DataView(data.buffer,data.byteOffset,data.byteLength);
    const bad=()=>storageError("文档压缩包不完整，或使用了当前版本不支持的压缩方式。");
    const i16=at=>view.getUint16(at,true), i32=at=>view.getUint32(at,true);
    const sig=(at,value)=>at>=0 && at+4<=data.length && i32(at)===value;
    let end=data.length-22;
    while (end>=Math.max(0,data.length-65557) &&
      !(sig(end,0x06054b50) && end+22+i16(end+20)===data.length)) end--;
    if (end<Math.max(0,data.length-65557) || i16(end+4) || i16(end+6)) bad();
    const length=i16(end+10), central=i32(end+16);
    if (!length || length>128 || i16(end+8)!==length || central+i32(end+12)!==end) bad();
    const utf=new TextDecoder("utf-8",{fatal:true});
    const names=new Map(), ranges=[];
    let at=central,total=0;
    for (let n=0;n<length;n++) {
      if (at+46>end || !sig(at,0x02014b50)) bad();
      const flags=i16(at+8), method=i16(at+10), crc=i32(at+16), size=i32(at+20), plain=i32(at+24);
      const count=i16(at+28), extra=i16(at+30), comment=i16(at+32), local=i32(at+42);
      const next=at+46+count+extra+comment;
      if (next>end || i16(at+34)!==0 || (flags & ~0x080e) || ![0,8].includes(method)) bad();
      const rawName=data.subarray(at+46,at+46+count), name=utf.decode(rawName);
      if (!/^[A-Za-z0-9_.\/\-\[\]]+$/.test(name) || name.startsWith("/") ||
        name.replace(/\/$/,"").split("/").some(piece=>!piece || piece==="." || piece==="..") || names.has(name.toLowerCase())) bad();
      if (local+30>central || !sig(local,0x04034b50) || i16(local+6)!==flags || i16(local+8)!==method || i16(local+26)!==count) bad();
      const start=local+30+count+i16(local+28);
      if (start+size>central || rawName.some((byte,i)=>byte!==data[local+30+i])) bad();
      if (!(flags&8) && (i32(local+14)!==crc || i32(local+18)!==size || i32(local+22)!==plain)) bad();
      total+=plain;
      if (total>8*1024*1024 || plain>2*1024*1024) storageError("文档解包体积超限。");
      names.set(name.toLowerCase(),{name,method,crc,start,size,plain});
      ranges.push([local,start+size]);
      at=next;
    }
    ranges.sort((a,b)=>a[0]-b[0]);
    if (at!==end || ranges.some((row,i)=>i>0 && row[0]<ranges[i-1][1])) bad();

    function crcOf(value) {
      let crc=0xffffffff;
      for (const byte of value) {
        crc^=byte;
        for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1) ? 0xedb88320 : 0);
      }
      return (crc^0xffffffff)>>>0;
    }
    async function partBytes(name, limit=2*1024*1024) {
      const item=names.get(name.toLowerCase());
      if (!item) storageError("文档缺少所需部件，无法读取完整题库。");
      if (item.plain>limit) storageError("文档图片字节数超限。");
      const input=data.subarray(item.start,item.start+item.size);
      let output=input;
      if (item.method===8) {
        let inflate;
        try {inflate=new DecompressionStream("deflate-raw");}
        catch {storageError("当前 WebView 缺少文档解压能力，请更新后再试。");}
        let offset=0;
        const compressed=new ReadableStream({
          pull(controller) {
            if (offset===input.length) {controller.close();return;}
            const next=Math.min(offset+1024,input.length);
            controller.enqueue(input.subarray(offset,next));
            offset=next;
          }
        });
        const source=compressed.pipeThrough(inflate).getReader();
        output=new Uint8Array(item.plain);
        let total=0;
        try {
          for (;;) {
            const {value,done}=await source.read();
            if (done) break;
            if (total+value.length>output.length) bad();
            output.set(value,total);total+=value.length;
          }
          if (total!==output.length) bad();
        } catch (error) {
          await source.cancel().catch(()=>{});
          bad();
        } finally {source.releaseLock();}
      }
      if (output.length!==item.plain || crcOf(output)!==item.crc) bad();
      return output;
    }
    async function xml(name) {
      const raw=utf.decode(await partBytes(name));
      if (/<!DOCTYPE|<!ENTITY/i.test(raw)) storageError("文档含当前版本不支持的 XML 声明。");
      const doc=new DOMParser().parseFromString(raw,"application/xml");
      if (doc.getElementsByTagNameNS("*","parsererror").length) storageError("文档 XML 损坏。");
      return doc.documentElement;
    }
    return {xml,bytes:partBytes,has:name=>names.has(name.toLowerCase()),names:[...names.keys()]};
  }

