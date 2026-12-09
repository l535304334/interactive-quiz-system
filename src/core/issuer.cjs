"use strict";
const crypto = require("node:crypto");

const productId = "tiku-v1-internal";
const keyId = "windows-v1-internal";
const domain = "TIKU-COMMERCIAL-WINDOWS-V1-INTERNAL";
const canonical = object => JSON.stringify(Object.fromEntries(Object.keys(object).sort().map(key => [key,object[key]])));
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");

function createIssuer(pair=crypto.generateKeyPairSync("ec", {namedCurve:"prime256v1"})) {
    const publicKey = pair.publicKey.export({format:"jwk"});
    function issue(request, artifact, label) {
        const {claim,raw,nonce,signature} = request;
        const material = Buffer.from(raw,"base64");
        const challenge = Buffer.from(nonce,"base64");
        const proof = Buffer.from(signature,"base64");
        if (claim.productId !== productId || claim.platform !== "windows" || claim.sku !== "windows" ||
            claim.orderRef !== "TEST-ONLY-ORDER" || claim.requestVersion !== "1" || claim.artifact !== artifact ||
            claim.envKeyHash !== hash(material) || material.length !== 65 || material[0] !== 4 ||
            challenge.length !== 32 || proof.length !== 64 || !["main","recovery"].includes(label))
            throw Error("Internal request does not match the current build, device or profile.");
        const environmentKey = crypto.createPublicKey({format:"jwk",key:{kty:"EC",crv:"P-256",
            x:material.subarray(1,33).toString("base64url"),y:material.subarray(33).toString("base64url")}});
        const binding = hash(canonical(claim));
        const message = Buffer.concat([Buffer.from("TIKU-WINDOWS-V1-INTERNAL-REQUEST\n1\n" + binding + "\n" + artifact + "\n"),challenge]);
        if (!crypto.verify("sha256",message,{key:environmentKey,dsaEncoding:"ieee-p1363"},proof)) throw Error("Request proof failed.");
        const data = {
            productId, licenseId:"internal-"+label+"-"+crypto.randomUUID(), orderRef:claim.orderRef, sku:"windows",
            platform:"windows", envKeyHash:claim.envKeyHash, entitledProductVersion:"1.0.0",
            issuedAt:String(Math.floor(Date.now()/1000)), purpose:"windows-v1-internal",issueKind:"initial",reissueIndex:"0"
        };
        const bytes = Buffer.from(canonical(data));
        const payload = Buffer.concat([Buffer.from(domain+"\n1\n"+keyId+"\n"),bytes]);
        const signed = crypto.sign("sha256",payload,{key:pair.privateKey,dsaEncoding:"ieee-p1363"});
        return canonical({keyId,payloadBase64url:bytes.toString("base64url"),signatureBase64url:signed.toString("base64url"),version:"1"});
    }
    return {publicKey,issue};
}

module.exports = {createIssuer};
