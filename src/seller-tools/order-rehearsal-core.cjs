"use strict";

const vm = require("node:vm");
const orderProofDomain = platform=>"TIKU-ORDER-SIMULATION-"+platform.toUpperCase();

function buildOrderRehearsalCore(html, publicKey, platform) {
    if(!["windows","android"].includes(platform))throw Error("Unknown rehearsal platform");
    const proofDomain=orderProofDomain(platform);
    function edit(before,after) {
        if(html.split(before).length!==2) throw Error("Order rehearsal anchor differs: "+before.slice(0,80));
        html=html.replace(before,()=>after);
    }
    const targetVar = platform === "android" ? "releaseAndroid" : "releaseWindows";
    const start="  const "+targetVar+" = Object.freeze(";
    const end=platform === "android" ? "  const androidTrust = new Map(releaseAndroid.keys);" : "  const windowsTrust = new Map(releaseWindows.keys);";
    const first=html.indexOf(start), last=html.indexOf(end,first);
    if(first<0 || last<first) throw Error("Order rehearsal trust section is missing");
    edit(html.slice(first,last),start+JSON.stringify({
        domain:proofDomain+"-LICENSE",purpose:"seller-order-simulation",productId:"tiku-v1-order-simulation",version:"1.0.0",
        skus:[platform,"dual"],keys:[["order-simulation-"+platform,publicKey]]
    })+");\n");
    edit(JSON.stringify("TIKU-"+platform.toUpperCase()+"-V1-INTERNAL-"),JSON.stringify(proofDomain+"-"));
    if(platform==="android") {
        const database=html.match(/"tiku-android-(?:license-candidate|internal-license-v1)-[a-f0-9]{24}"/)?.[0];
        if(!database) throw Error("Android rehearsal authorization database anchor is missing");
        edit(database,'"tiku-android-order-rehearsal-v1"');
    } else {
        const database=html.match(/"tiku-v1-internal-license-v1-[a-f0-9]{24}"/)?.[0];
        if(!database) throw Error("Windows rehearsal authorization database anchor is missing");
        edit(database,'"tiku-windows-order-rehearsal-v1"');
        edit('"tiku-v1-internal-learning-v1"','"tiku-windows-order-rehearsal-learning-v1"');
    }
    edit('!(license.issueKind==="initial" && license.reissueIndex==="0" ||\n            license.issueKind==="reissue" && /^[1-9][0-9]{0,5}$/.test(license.reissueIndex))) reject("BAD_FIELDS");',
        '!/^SIM-[A-Z0-9-]{2,56}$/.test(license.orderRef) || !/^simulation-[a-f0-9-]{36}$/.test(license.licenseId) ||\n'+
        '          !(license.issueKind==="initial" && license.reissueIndex==="0" ||\n'+
        '            license.issueKind==="reissue" && /^[1-9][0-9]{0,5}$/.test(license.reissueIndex))) reject("BAD_FIELDS");');
    edit("<h1>题库内部测试版</h1>","<h1>题库订单演练</h1>");
    edit(platform==="windows" ? "请选择本机这个工作区的测试许可。" :
        "请导出这台设备的测试申请，然后导入对应的 Android 测试许可。","请使用虚拟订单编号和演练许可证。");
    const button='<button data-action="activation-request" type="button">导出测试申请</button>';
    edit(button,[
        '<label for="order-rehearsal-ref">虚拟订单号</label>',
        '<input id="order-rehearsal-ref" type="text" maxlength="60" autocomplete="off" placeholder="SIM-…">',
        '<label for="order-rehearsal-sku">购买规格</label>',
        '<select id="order-rehearsal-sku"><option value="'+platform+'">'+(platform==="windows"?"Windows":"Android")+
            ' 单平台</option><option value="dual">双平台</option></select>',
        button
    ].join("\n"));
    edit('      const env = await windowsRpc("initialize-identity");\n'+
         '      const policy = currentPolicy();\n'+
         '      const claim = {requestVersion:"1",productId:policy.productId,platform:activePlatform,sku:activePlatform,\n'+
         '        orderRef:"TEST-ONLY-ORDER",envKeyHash:env.sha256,artifact:windowsHost.artifact};',
         '      const orderRef=document.querySelector("#order-rehearsal-ref").value.trim().toUpperCase();\n'+
         '      const sku=document.querySelector("#order-rehearsal-sku").value;\n'+
         '      const policy=currentPolicy();\n'+
         '      if(!/^SIM-[A-Z0-9-]{2,56}$/.test(orderRef) || !policy.skus.includes(sku))\n'+
         '        return display("ORDER_REF_INVALID","请输入有效的演练订单号和购买规格。");\n'+
         '      const env = await windowsRpc("initialize-identity");\n'+
         '      const claim = {requestVersion:"1",productId:policy.productId,platform:activePlatform,sku,orderRef,\n'+
         '        requestId:"REQ-"+crypto.randomUUID().toUpperCase(),envKeyHash:env.sha256,artifact:windowsHost.artifact};');
    const marker='<script id="c1-active">';
    const offset=html.indexOf(marker)+marker.length;
    new vm.Script(html.slice(offset,html.indexOf("</script>",offset)));
    return html;
}

module.exports = {buildOrderRehearsalCore,orderProofDomain};
