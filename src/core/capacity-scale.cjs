"use strict";

const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const vm=require("node:vm");
const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");

function adaptCapacity(core, {ceilingOnly=false, platform="windows", releaseUpgrade=false}={}) {
    let html=core;
    function edit(before,after) {
        if(html.split(before).length!==2) throw Error("Capacity anchor: "+before.slice(0,140));
        html=html.replace(before,()=>after);
    }
    edit("  const maxInternalQuestions = 200;",
        "  const maxInternalQuestions = 200;\n  const maxInternalCatalogQuestions = 10000;");
    edit("catalog.questions.length > maxInternalQuestions)", "catalog.questions.length > maxInternalCatalogQuestions)");
    edit('if (active.size > maxInternalQuestions) storageError("超出内部版本 200 道题上限。");',
        'if (active.size > maxInternalCatalogQuestions) storageError("超出容量验证版累计 10000 道题上限。");');
    if(ceilingOnly) return html;

    if(releaseUpgrade) {
        const name='  const storageName = "tiku-v1-internal-learning-v1";';
        edit(name,name+'\n  const storageVersion = 2;');
        edit('      const request = indexedDB.open(storageName, 1);\n'+
             '      request.onupgradeneeded = () => {\n'+
             '        try { requireGrant(); } catch { request.transaction.abort(); return; }\n'+
             '        for (const name of stores) request.result.createObjectStore(name);',
             '      const request = indexedDB.open(storageName,storageVersion);\n'+
             '      request.onupgradeneeded = ({oldVersion}) => {\n'+
             '        try { requireGrant(); } catch { request.transaction.abort(); return; }\n'+
             '        if(oldVersion===0) {\n'+
             '          for(const name of stores) request.result.createObjectStore(name);\n'+
             '        } else if(oldVersion!==1 || !equalStorage(Array.from(request.result.objectStoreNames).sort(),[...stores].sort())) {\n'+
             '          request.transaction.abort();\n'+
             '        }\n'+
             '        // The newer database version prevents an older app from touching the larger records.');
        edit('    const request = indexedDB.open(storageName,1);\n    request.onupgradeneeded = () => request.transaction.abort();',
             '    const request = indexedDB.open(storageName);\n    request.onupgradeneeded = () => request.transaction.abort();');
    }

    edit("  const maxInternalBackupEvents = 150;","  const maxInternalBackupEvents = 10000;");
    edit("  const maxInternalFile = 512 * 1024;",
        "  const maxInternalFile = 512 * 1024;\n  const maxCapacityBackupBytes = 16 * 1024 * 1024;");
    edit("    if (bytes.length > maxInternalFile) storageError(\"DOWNLOAD_TOO_LARGE\");",
        "    if (bytes.length > (prefix === \"learning-backup\" ? maxCapacityBackupBytes : maxInternalFile)) storageError(\"DOWNLOAD_TOO_LARGE\");");
    edit("encoder.encode(serial(probe)).length > maxInternalFile","encoder.encode(serial(probe)).length > maxCapacityBackupBytes");
    edit("fileBytes(file,maxInternalFile),maxInternalFile","fileBytes(file,maxCapacityBackupBytes),maxCapacityBackupBytes");
    edit("备份文件无法读取、已截断或超出 512 KB。","备份文件无法读取、已截断或超出 16 MB。");
    edit("文件无法读取、格式损坏或超出 512 KB。","文件无法读取、格式损坏或超出 16 MB。");
    const download="  async function downloadInternalJson(prefix, data) {";
    edit(download,[
        '  async function downloadCapacityBackup(name, bytes) {',
        '    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),',
        '      byte=>byte.toString(16).padStart(2,"0")).join("");',
        '    const {token} = await windowsRpc("backup-start",{name,length:bytes.length,sha256});',
        '    if(!/^[a-f0-9-]{36}$/.test(token)) storageError("DOWNLOAD_FAILED");',
        '    try {',
        '      for(let offset=0,index=0;offset<bytes.length;offset+=96*1024,index++) {',
        '        const chunk=bytes.subarray(offset,offset+96*1024);',
        '        let binary="";',
        '        for(let i=0;i<chunk.length;i+=8192)binary+=String.fromCharCode(...chunk.subarray(i,i+8192));',
        '        const {next}=await windowsRpc("backup-chunk",{token,index,content:btoa(binary)});',
        '        if(next!==index+1)storageError("DOWNLOAD_FAILED");',
        '      }',
        '      const result=await windowsRpc("backup-finish",{token});',
        '      if(result.name!==name)storageError("DOWNLOAD_FAILED");',
        '      return name;',
        '    } catch(error) {',
        '      if(windowsHost && !["DOWNLOAD_CANCELLED","SAVE_FAILED","SAVE_PARTIAL","SAVE_UNAVAILABLE","SAVE_RESULT_UNKNOWN"].includes(error.message))',
        '        await windowsRpc("backup-abort",{token}).catch(()=>{});',
        '      throw error;',
        '    }',
        '  }',
        '',
        download
    ].join("\n"));
    edit('    let binary = "";\n    for (let offset = 0; offset < bytes.length; offset += 8192)',
        '    if(activePlatform==="android" && prefix==="learning-backup" && bytes.length>maxInternalFile)return downloadCapacityBackup(name,bytes);\n'+
        '    let binary = "";\n    for (let offset = 0; offset < bytes.length; offset += 8192)');
    edit('        const name = await downloadInternalJson("learning-backup",pack);',
        '        let name;\n'+
        '        try { name = await downloadInternalJson("learning-backup",pack); }\n'+
        '        catch(error) {\n'+
        '          if(error.message==="DOWNLOAD_CANCELLED") { announce("CANCELLED","已取消保存备份。"); return; }\n'+
        '          if(error.message==="SAVE_PARTIAL") { announce("DATA_ERROR","保存未完成。所选位置可能留有不完整的备份，请检查后重试。"); return; }\n'+
        '          throw error;\n'+
        '        }');
    edit('announce("BACKUP_SAVED","备份已保存。可从窗口的「工作区 → 打开导出目录」找到 " + name);',
        'announce("BACKUP_SAVED",activePlatform==="android" ? "备份已保存到你选择的位置。默认文件名 " + name : "备份已保存。可从窗口的「工作区 → 打开导出目录」找到 " + name);');

    edit('if (total > 1048576) storageError("INPUT");','if (total > 24 * 1024 * 1024) storageError("INPUT");');
    const chunks=fs.readFileSync(path.join(__dirname,"capacity-records.js"),"utf8").replaceAll("\r\n","\n");
    const records="  function internalRecords(learning, archive = [], media = []) {";
    edit(records,chunks+"\n"+records);
    edit('    const rows = [{kind:"data",id:"learning",text:serial(learning)}];','    const rows = writeCapacityRecord("learning",learning);');
    edit('    if (archive.length) rows.push({kind:"data",id:internalArchiveId,text:serial(archive)});',
         '    if (archive.length) rows.push(...writeCapacityRecord(internalArchiveId,archive));');
    edit('    const row = snapshot.data.objects.find(item => item.kind === "data" && item.id === internalArchiveId);\n'+
         '    if (!row) return [];\n    const archive = JSON.parse(row.text);',
         '    const archive = readCapacityRecord(snapshot.data.objects,internalArchiveId);\n    if (archive===undefined) return [];');
    edit('        doc = JSON.parse(rows[0].text);','        doc = readCapacityRecord(snapshot.data.objects,learningRecord);');
    edit('const objects=snapshot.data.objects.filter(row=>!(row.kind==="data" && row.id===learningRecord));',
        'const objects=snapshot.data.objects.filter(row=>!isCapacityRecord(row,learningRecord));');
    edit('objects.push({kind:"data",id:learningRecord,text:serial({...doc,...changed})});',
        'objects.push(...writeCapacityRecord(learningRecord,{...doc,...changed}));');
    if(!releaseUpgrade)edit("题库 · 跨平台内部测试版","题库 · 跨平台独立容量验证版");
    const marker='<script id="c1-active">';
    const offset=html.indexOf(marker)+marker.length;
    new vm.Script(html.slice(offset,html.indexOf("</script>",offset)));
    return html;
}

function adaptWindowsCapacityHost(source,{preserveProfile=false}={}) {
    let result=source.replaceAll("\r\n","\n");
    function edit(before,after) {
        if(result.split(before).length!==2) throw Error("Capacity host anchor: "+before);
        result=result.replace(before,()=>after);
    }
    if(!preserveProfile) {
        edit('"https://tiku-v1-internal.invalid"','"https://tiku-v1-capacity.invalid"');
        edit('const string KeyPrefix = "Tiku-V1-Internal-";','const string KeyPrefix = "Tiku-V1-Capacity-";');
        edit('"windows-step1", "profiles", workspace','"windows-step1", "capacity-profiles", workspace');
        edit(String.raw`"Local\\TikuV1Internal-"`,String.raw`"Local\\TikuV1Capacity-"`);
        edit('Text = "题库 · Windows 内部版 · "','Text = "题库 · Windows 独立容量验证版 · "');
    }
    edit('if(inputLength > 710*1024) throw new InvalidDataException();',
        'if(inputLength > 23*1024*1024) throw new InvalidDataException();');
    edit('            var bytes = Convert.FromBase64String(content);\n'+
         '            if (bytes.Length == 0 || bytes.Length > 512 * 1024) throw new InvalidDataException();',
         '            var limit = name.StartsWith("learning-backup-", StringComparison.Ordinal) ? 16 * 1024 * 1024 : 512 * 1024;\n'+
         '            if (content.Length > ((limit + 2) / 3) * 4) throw new InvalidDataException();\n'+
         '            var bytes = Convert.FromBase64String(content);\n'+
         '            if (bytes.Length == 0 || bytes.Length > limit) throw new InvalidDataException();');
    return result;
}

if (require.main===module) {
    const [input,expected,output,mode] = process.argv.slice(2);
    const core=fs.readFileSync(input,"utf8");
    if (sha(core)!==expected) throw Error("Unexpected base core");
    const html=adaptCapacity(core,{ceilingOnly:mode==="--ceiling-only",platform:mode==="--android" ? "android" : "windows"});
    fs.writeFileSync(output,html,{flag:"wx"});
    console.log(sha(html));
}

module.exports={adaptCapacity,adaptWindowsCapacityHost};
