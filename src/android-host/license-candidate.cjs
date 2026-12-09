"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");

const domain = "TIKU-ANDROID-V1-INTERNAL-LICENSE";
const purpose = "android-v1-internal";
const productId = "tiku-android-v1-internal";
const version = "1.0.0";
const keyId = "android-v1-internal";
const orderRef = "TEST-ONLY-ORDER";
const sha256 = /^[a-f0-9]{64}$/;
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
const canonical = data => JSON.stringify(Object.fromEntries(Object.keys(data).sort().map(key => [key,data[key]])));

function readPublicKey(file) {
    const jwk = JSON.parse(fs.readFileSync(file,"utf8"));
    if (Object.keys(jwk).sort().join(",") !== "crv,kty,x,y" || jwk.kty !== "EC" || jwk.crv !== "P-256")
        throw Error("Expected the Android candidate's P-256 public key only");
    return crypto.createPublicKey({key:jwk,format:"jwk"}).export({format:"jwk"});
}

const policy = publicKey => ({domain,purpose,productId,version,skus:["android","dual"],keys:[[keyId,publicKey]]});

function fromBase64(value,length) {
    if (typeof value !== "string" || value.length !== 4 * Math.ceil(length/3))
        throw Error("INVALID_ANDROID_REQUEST");
    const bytes = Buffer.from(value,"base64");
    if (bytes.length !== length || bytes.toString("base64") !== value)
        throw Error("INVALID_ANDROID_REQUEST");
    return bytes;
}

function issueForCandidate(request, artifact, privateKey) {
    if (!request || Object.keys(request).sort().join(",")!=="claim,nonce,raw,signature")
        throw Error("INVALID_ANDROID_REQUEST");
    const {claim,raw,nonce,signature} = request;
    const environmentKey = fromBase64(raw,65);
    const salt = fromBase64(nonce,32);
    const proof = fromBase64(signature,64);
    const identity = hash(environmentKey);
    const expected = {requestVersion:"1",productId,platform:"android",sku:"android",orderRef,envKeyHash:identity,artifact};
    if (!sha256.test(artifact) || !claim || canonical(claim) !== canonical(expected) || environmentKey[0] !== 4 ||
        privateKey?.type !== "private" || privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1")
        throw Error("INVALID_ANDROID_REQUEST");
    const device = crypto.createPublicKey({format:"jwk",key:{kty:"EC",crv:"P-256",
        x:environmentKey.subarray(1,33).toString("base64url"),y:environmentKey.subarray(33).toString("base64url")}});
    const requestFrame = Buffer.concat([
        Buffer.from("TIKU-ANDROID-V1-INTERNAL-REQUEST\n1\n"+hash(canonical(claim))+"\n"+artifact+"\n"),salt
    ]);
    if (!crypto.verify("sha256",requestFrame,{key:device,dsaEncoding:"ieee-p1363"},proof))
        throw Error("INVALID_ANDROID_REQUEST_PROOF");
    const payload = Buffer.from(canonical({
        productId,licenseId:"android-license-"+crypto.randomUUID(),orderRef,sku:"android",platform:"android",
        envKeyHash:identity,entitledProductVersion:version,issuedAt:String(Math.floor(Date.now()/1000)),
        purpose,issueKind:"initial",reissueIndex:"0"
    }));
    const message = Buffer.concat([Buffer.from(domain+"\n1\n"+keyId+"\n"),payload]);
    const signed = crypto.sign("sha256",message,{key:privateKey,dsaEncoding:"ieee-p1363"});
    return canonical({keyId,payloadBase64url:payload.toString("base64url"),signatureBase64url:signed.toString("base64url"),version:"1"});
}

module.exports = {readPublicKey,policy,issueForCandidate};
