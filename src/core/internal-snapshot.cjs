"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function activateSnapshots(html) {
    const edit=(from,to)=>{
        if(html.split(from).length!==2) throw Error("Snapshot anchor: "+from.slice(0,100));
        html=html.replace(from,()=>to);
    };
    edit('    async function prepareInternalRestore(data) {\n      const {snapshot} = await internalData();',
        asset("internal-snapshot-storage.js")+'\n\n    async function prepareInternalRestore(data,expectedBase) {\n      const {snapshot} = await internalData();\n      if (expectedBase && !equalStorage(tuple(snapshot.control),tuple(expectedBase))) storageError("SNAPSHOT_CHANGED");');
    edit('        saveRoutineSettings,previewBank:previewInternalBank,',
      '        listSnapshots:listInternalSnapshots,createSnapshot:createInternalSnapshot,previewSnapshot:previewInternalSnapshot,prepareSnapshotRestore:prepareInternalSnapshotRestore,\n        saveRoutineSettings,previewBank:previewInternalBank,');
    edit('  function mountInternalData(panel, port, lifecycle, controls) {',
        asset("internal-snapshots.js")+'\n\n  function mountInternalData(panel, port, lifecycle, controls) {');
    edit('    const listener = {signal:lifecycle.signal};\n    const active = () => !lifecycle.signal.aborted;\n    let bank;',
      '    const listener = {signal:lifecycle.signal};\n    const active = () => !lifecycle.signal.aborted;\n    const snapshots = mountInternalSnapshots(panel,port,lifecycle,controls.run,restorePrepared);\n    let bank;');
    edit('      const available = editable && !!shown;',
      '      const available = editable && !!shown;\n      snapshots.update(shown,available);');
    edit('            <p id="internal-status" role="status"></p>',
      asset("internal-snapshot-drawer.html")+'\n            <p id="internal-status" role="status"></p>');
    edit('</main>\n<script id="c1-active">',asset("internal-snapshot-dialog.html")+'\n</main>\n<script id="c1-active">');
    const style=html.indexOf("</style>");
    if(style<0)throw Error("Snapshot stylesheet anchor missing");
    html=html.slice(0,style)+asset("internal-snapshot.css")+"\n"+html.slice(style);
    return html;
}
module.exports={activateSnapshots};

