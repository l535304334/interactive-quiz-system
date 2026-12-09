"use strict";

const crypto=require("node:crypto");
const fs=require("node:fs");
const {DatabaseSync}=require("node:sqlite");

const products=Object.freeze({windows:1900,android:1900,dual:3900});
const PAID_REISSUE_CENTS=1000;
const SINGAPORE_OFFSET_MS=8*60*60*1000;
const channels=new Set(["windows","android"]);
const product="tiku-v1-order-simulation";
const applicationId=0x544b534d;
const maxSigningDelay=24*60*60*1000;
const id=/^[A-Z][A-Z0-9-]{1,63}$/;
const sha=/^[a-f0-9]{64}$/;
const millis=n=>Number.isSafeInteger(n) && n>=0 && n<=8640000000000000;
function freeWindowEnd(paidAtMs) {
    if(!millis(paidAtMs)) fail("REISSUE_WINDOW_DECISION");
    const local=new Date(paidAtMs+SINGAPORE_OFFSET_MS);
    const y=local.getUTCFullYear()+1;
    const m=local.getUTCMonth(), d=local.getUTCDate();
    const hh=local.getUTCHours(), mm=local.getUTCMinutes(), ss=local.getUTCSeconds(), ms=local.getUTCMilliseconds();
    const target=(m===1 && d===29) ? Date.UTC(y,2,1,hh,mm,ss,ms) : Date.UTC(y,m,d,hh,mm,ss,ms);
    const end=target-SINGAPORE_OFFSET_MS;
    if(!millis(end)) fail("REISSUE_WINDOW_DECISION");
    return end;
}
const canonical=value=>JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])));
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
const fields=(value,keys)=>value && typeof value==="object" && Object.keys(value).sort().join(",")===keys;
const fail=code=>{throw Error(code);};

function fromBase64(value, length) {
    if(typeof value!=="string" || value.length!==4*Math.ceil(length/3)) fail("REQUEST_FORMAT");
    const bytes=Buffer.from(value,"base64");
    if(bytes.length!==length || bytes.toString("base64")!==value) fail("REQUEST_FORMAT");
    return bytes;
}

function verifyRequest(request,order,artifacts) {
    if(!fields(request,"claim,nonce,raw,signature") ||
        !fields(request.claim,"artifact,envKeyHash,orderRef,platform,productId,requestId,requestVersion,sku")) fail("REQUEST_FORMAT");
    const claim=request.claim;
    if(claim.requestVersion!=="1" || claim.productId!==product || typeof claim.requestId!=="string" || !id.test(claim.requestId)) fail("REQUEST_FORMAT");
    if(claim.orderRef!==order.ref || claim.sku!==order.sku || !channels.has(claim.platform) ||
        (order.sku!=="dual" && claim.platform!==order.sku)) fail("ORDER_SCOPE");
    if(claim.artifact!==artifacts[claim.platform]) fail("REQUEST_ARTIFACT");
    const material=fromBase64(request.raw,65), nonce=fromBase64(request.nonce,32), proof=fromBase64(request.signature,64);
    if(material[0]!==4 || hash(material)!==claim.envKeyHash) fail("REQUEST_ENVIRONMENT");
    const binding=hash(canonical(claim));
    const prefix="TIKU-ORDER-SIMULATION-"+claim.platform.toUpperCase()+"-REQUEST\n1\n";
    const message=Buffer.concat([Buffer.from(prefix+binding+"\n"+claim.artifact+"\n"),nonce]);
    let key;
    try {
        key=crypto.createPublicKey({format:"jwk",key:{kty:"EC",crv:"P-256",x:material.subarray(1,33).toString("base64url"),
            y:material.subarray(33).toString("base64url")}});
    } catch {fail("REQUEST_ENVIRONMENT");}
    if(!crypto.verify("sha256",message,{key,dsaEncoding:"ieee-p1363"},proof)) fail("REQUEST_PROOF");
    return {id:claim.requestId,platform:claim.platform,env:claim.envKeyHash,binding};
}

function signLicense(value,key,platform) {
    const keyId="order-simulation-"+platform;
    const domain="TIKU-ORDER-SIMULATION-"+platform.toUpperCase()+"-LICENSE";
    const payload=Buffer.from(canonical(value));
    const message=Buffer.concat([Buffer.from(domain+"\n1\n"+keyId+"\n"),payload]);
    const signature=crypto.sign("sha256",message,{key,dsaEncoding:"ieee-p1363"});
    if(!crypto.verify("sha256",message,{key:crypto.createPublicKey(key),dsaEncoding:"ieee-p1363"},signature))
        fail("SIGNED_ORIGINAL_VERIFICATION");
    return canonical({keyId,payloadBase64url:payload.toString("base64url"),signatureBase64url:signature.toString("base64url"),version:"1"});
}

function openSeller(filename,{artifacts,signerKeys,now=Date.now}) {
    const builds={}, keys={};
    for(const platform of channels) {
        if(typeof artifacts?.[platform]!=="string" || !sha.test(artifacts[platform])) fail("SIMULATION_ARTIFACT");
        builds[platform]=artifacts[platform];
        const key=signerKeys?.[platform];
        if(key?.type!=="private" || key.asymmetricKeyType!=="ec" || key.asymmetricKeyDetails?.namedCurve!=="prime256v1")
            fail("SIMULATION_KEY");
        keys[platform]=key;
    }
    const domainBinding=hash(canonical({
        ...builds,windowsKey:crypto.createPublicKey(keys.windows).export({type:"spki",format:"der"}).toString("base64"),
        androidKey:crypto.createPublicKey(keys.android).export({type:"spki",format:"der"}).toString("base64")
    }));
    const existing=fs.lstatSync(filename,{throwIfNoEntry:false});
    if(existing) {
        if(!existing.isFile()) fail("SIMULATION_DOMAIN");
        const fd=fs.openSync(filename,"r");
        const header=Buffer.alloc(72);
        try {
            if(fs.readSync(fd,header,0,header.length,0)!==header.length ||
                !header.subarray(0,16).equals(Buffer.from("SQLite format 3\0")) ||
                header.readUInt32BE(68)!==applicationId) fail("SIMULATION_DOMAIN");
        } finally {fs.closeSync(fd);}

    }
    const db=new DatabaseSync(filename);
    const run=(sql,...args)=>db.prepare(sql).run(...args);
    const get=(sql,...args)=>db.prepare(sql).get(...args);
    const all=(sql,...args)=>db.prepare(sql).all(...args);
    function transaction(body,write=true) {
        db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
        try {const result=body();db.exec("COMMIT");return result;}
        catch(error) {if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    }
    try {
        db.exec("PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;");
        // Once the private database's format is confirmed, a read-write handle lets SQLite
        // recover a hot journal before checking the binding and opening the exercise.
        if(existing && get("SELECT binding FROM simulation WHERE id=1")?.binding!==domainBinding) fail("SIMULATION_DOMAIN");
        db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;");
        transaction(()=>{
            db.exec(`
                CREATE TABLE IF NOT EXISTS simulation (id INTEGER PRIMARY KEY CHECK (id=1), binding TEXT NOT NULL, highWaterMs INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS orders (ref TEXT PRIMARY KEY, sku TEXT NOT NULL, paidCents INTEGER NOT NULL,
                    paidAt INTEGER NOT NULL, version TEXT NOT NULL, exerciseFreeUntil INTEGER);
                CREATE TABLE IF NOT EXISTS requests (orderRef TEXT NOT NULL REFERENCES orders(ref), id TEXT NOT NULL, platform TEXT NOT NULL,
                    env TEXT NOT NULL, binding TEXT NOT NULL, PRIMARY KEY (orderRef,id));
                CREATE TABLE IF NOT EXISTS arrivals (orderRef TEXT NOT NULL REFERENCES orders(ref), ref TEXT NOT NULL, requestId TEXT,
                    receivedAt INTEGER NOT NULL, checkedAt INTEGER NOT NULL, valid INTEGER NOT NULL, reason TEXT,
                    PRIMARY KEY (orderRef,ref), FOREIGN KEY (orderRef,requestId) REFERENCES requests(orderRef,id));
                CREATE TABLE IF NOT EXISTS originals (id TEXT PRIMARY KEY, orderRef TEXT NOT NULL REFERENCES orders(ref), platform TEXT NOT NULL,
                    env TEXT NOT NULL, reissueIndex INTEGER NOT NULL, startedAt INTEGER NOT NULL, original TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS persistence (licenseId TEXT PRIMARY KEY REFERENCES originals(id), signedAt INTEGER NOT NULL);
                CREATE INDEX IF NOT EXISTS originals_order ON originals(orderRef,platform,reissueIndex);
                CREATE TABLE IF NOT EXISTS requestItems (orderRef TEXT NOT NULL, requestId TEXT NOT NULL, licenseId TEXT NOT NULL REFERENCES originals(id),
                    PRIMARY KEY (orderRef,requestId), FOREIGN KEY (orderRef,requestId) REFERENCES requests(orderRef,id));
                CREATE TABLE IF NOT EXISTS sends (licenseId TEXT NOT NULL REFERENCES originals(id), ref TEXT NOT NULL,
                    result TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (licenseId,ref));
                CREATE TABLE IF NOT EXISTS confirmations (licenseId TEXT PRIMARY KEY REFERENCES originals(id), at INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS paidReissues (licenseId TEXT PRIMARY KEY REFERENCES originals(id), paymentRef TEXT NOT NULL UNIQUE, paidCents INTEGER NOT NULL);
            `);
            const simCols=all("PRAGMA table_info(simulation)").map(col=>col.name);
            if(!simCols.includes("highWaterMs")) {
                db.exec("ALTER TABLE simulation ADD COLUMN highWaterMs INTEGER NOT NULL DEFAULT 0");
                const existingMax=get(`SELECT MAX(observed) AS at FROM (
                    SELECT checkedAt AS observed FROM arrivals
                    UNION ALL SELECT startedAt FROM originals
                    UNION ALL SELECT signedAt FROM persistence
                    UNION ALL SELECT at FROM sends
                    UNION ALL SELECT at FROM confirmations
                )`).at ?? 0;
                run("UPDATE simulation SET highWaterMs=? WHERE id=1",existingMax);
            }
            const row=get("SELECT binding FROM simulation WHERE id=1");
            if(row ? row.binding!==domainBinding : get("SELECT 1 AS present FROM orders LIMIT 1")) fail("SIMULATION_DOMAIN");
            if(!row) {
                db.exec("PRAGMA application_id="+applicationId);
                run("INSERT INTO simulation (id,binding,highWaterMs) VALUES(1,?,0)",domainBinding);
            }
        });
    } catch(error) {db.close();throw error;}
    function at() {
        const value=now();
        if(!millis(value)) fail("CLOCK_FORMAT");
        return value;
    }
    function foundOrder(ref) {
        const order=get("SELECT * FROM orders WHERE ref=?",ref);
        if(!order) fail("ORDER_NOT_FOUND");
        return order;
    }
    function foundOriginal(ref,licenseId) {
        const row=get("SELECT * FROM originals WHERE id=? AND orderRef=?",licenseId,ref);
        if(!row) fail("LICENSE_NOT_FOUND");
        return row;
    }
    function globalHighWater() {
        return get("SELECT highWaterMs FROM simulation WHERE id=1")?.highWaterMs ?? 0;
    }
    function advanceHighWater(ts) {
        const current=globalHighWater();
        if(ts<current) fail("CLOCK_REVERSED");
        if(ts>current) run("UPDATE simulation SET highWaterMs=? WHERE id=1",ts);
    }
    function register(order) {
        const nowMs=at();
        if(!order || typeof order.ref!=="string" || !/^SIM-[A-Z0-9-]{2,56}$/.test(order.ref) ||
            order.version!=="1.0.0" || !millis(order.paidAt) || order.paidAt>nowMs ||
            !Object.hasOwn(products,order.sku) || order.paidCents!==products[order.sku]) fail("ORDER_PAYMENT");
        const freeUntil=order.exerciseFreeUntil===undefined ? freeWindowEnd(order.paidAt) : order.exerciseFreeUntil;
        if(freeUntil!==null && (!millis(freeUntil) || freeUntil<=order.paidAt))
            fail("REISSUE_WINDOW_DECISION");
        transaction(()=>{
            advanceHighWater(nowMs);
            const fields={ref:order.ref,sku:order.sku,paidCents:order.paidCents,paidAt:order.paidAt,
                version:order.version,exerciseFreeUntil:freeUntil};
            const old=get("SELECT * FROM orders WHERE ref=?",order.ref);
            if(old) {
                if(canonical(old)!==canonical(fields)) fail("ORDER_CONFLICT");
                return;
            }
            run("INSERT INTO orders VALUES(?,?,?,?,?,?)",...Object.values(fields));
        });
    }
    function receive(ref,request,{receivedAt,receiptRef,returnAvailable}) {
        if(typeof receiptRef!=="string" || !id.test(receiptRef) || !millis(receivedAt) || typeof returnAvailable!=="boolean")
            fail("ARRIVAL_FORMAT");
        return transaction(()=>{
            const order=foundOrder(ref), checkedAt=at();
            advanceHighWater(checkedAt);
            if(receivedAt>checkedAt || receivedAt<order.paidAt) fail("ARRIVAL_TIME");
            let data, reason=null;
            try {
                data=verifyRequest(request,order,builds);
                if(!returnAvailable) fail("RETURN_CHANNEL");
                const old=get("SELECT binding FROM requests WHERE orderRef=? AND id=?",ref,data.id);
                if(old && old.binding!==data.binding) fail("REQUEST_CONFLICT");
            } catch(error) {
                if(!/^(?:REQUEST_[A-Z]+|ORDER_SCOPE|RETURN_CHANNEL)$/.test(error.message)) throw error;
                reason=error.message;
            }
            const requestId=reason ? null : data.id;
            const previous=get("SELECT requestId,receivedAt,checkedAt,valid,reason FROM arrivals WHERE orderRef=? AND ref=?",ref,receiptRef);
            if(previous) {
                if(previous.requestId!==requestId || previous.receivedAt!==receivedAt || previous.reason!==reason)
                    fail("ARRIVAL_CONFLICT");
                return {...previous,valid:Boolean(previous.valid)};
            }
            if(!reason)
                run("INSERT OR IGNORE INTO requests VALUES(?,?,?,?,?)",ref,data.id,data.platform,data.env,data.binding);
            run("INSERT INTO arrivals VALUES(?,?,?,?,?,?,?)",ref,receiptRef,requestId,receivedAt,checkedAt,reason?0:1,reason);
            return {requestId,receivedAt,checkedAt,valid:!reason,reason};
        });
    }
    function firstValid(ref,platform) {
        return get(`SELECT MIN(a.receivedAt) AS at FROM arrivals a JOIN requests r
            ON a.orderRef=r.orderRef AND a.requestId=r.id WHERE a.valid=1 AND r.orderRef=? AND r.platform=?`,ref,platform).at;
    }
    function result(row) {
        const firstValidReceivedAt=firstValid(row.orderRef,row.platform);
        const signedAt=get("SELECT signedAt FROM persistence WHERE licenseId=?",row.id)?.signedAt ?? null;
        return {original:row.original,licenseId:row.id,firstValidReceivedAt,signedAt,
            onTime:row.reissueIndex===0 && signedAt!==null ? signedAt>=firstValidReceivedAt && signedAt-firstValidReceivedAt<=maxSigningDelay : null};
    }
    function reissues(ref) {
        return get("SELECT COUNT(*) AS count FROM originals WHERE orderRef=? AND reissueIndex>0",ref).count;
    }
    function observedHighWater(ref) {
        const time=get(`SELECT MAX(observed) AS at FROM (
            SELECT checkedAt AS observed FROM arrivals WHERE orderRef=?
            UNION ALL SELECT startedAt FROM originals WHERE orderRef=?
            UNION ALL SELECT p.signedAt FROM persistence p JOIN originals o ON o.id=p.licenseId WHERE o.orderRef=?
            UNION ALL SELECT s.at FROM sends s JOIN originals o ON o.id=s.licenseId WHERE o.orderRef=?
            UNION ALL SELECT c.at FROM confirmations c JOIN originals o ON o.id=c.licenseId WHERE o.orderRef=?
        )`,ref,ref,ref,ref,ref).at;
        return time ?? 0;
    }
    function freeReissuesUsed(ref) {
        return get(`SELECT COUNT(*) AS count FROM originals o LEFT JOIN paidReissues p ON o.id=p.licenseId
            WHERE o.orderRef=? AND o.reissueIndex>0 AND p.licenseId IS NULL`,ref).count;
    }
    function paidReissuesUsed(ref) {
        return get(`SELECT COUNT(*) AS count FROM originals o JOIN paidReissues p ON o.id=p.licenseId
            WHERE o.orderRef=?`,ref).count;
    }
    function issue(ref,requestId,options) {
        const hasPaidOption=Boolean(options && (options.paidReissueCents!==undefined || options.paymentRef!==undefined));
        const record=transaction(()=>{
            const order=foundOrder(ref);
            const request=get("SELECT * FROM requests WHERE orderRef=? AND id=?",ref,requestId);
            if(!request) fail("REQUEST_NOT_VALID");
            const previous=get(`SELECT orig.* FROM originals orig JOIN requestItems item ON orig.id=item.licenseId
                WHERE item.orderRef=? AND item.requestId=?`,ref,requestId);
            if(previous) {
                if(hasPaidOption) {
                    const prevPaid=get("SELECT paymentRef,paidCents FROM paidReissues WHERE licenseId=?",previous.id);
                    if(!prevPaid || prevPaid.paidCents!==options.paidReissueCents || prevPaid.paymentRef!==options.paymentRef)
                        fail("PAID_REISSUE_CONFLICT");
                }
                return {id:previous.id,created:false};
            }
            const latest=get("SELECT * FROM originals WHERE orderRef=? AND platform=? ORDER BY reissueIndex DESC LIMIT 1",ref,request.platform);
            const startedAt=at(), first=firstValid(ref,request.platform);
            if(startedAt<first || startedAt<observedHighWater(ref) || startedAt<globalHighWater()) fail("CLOCK_REVERSED");
            advanceHighWater(startedAt);
            const sameEnvironment=get("SELECT * FROM originals WHERE orderRef=? AND platform=? AND env=? ORDER BY reissueIndex DESC LIMIT 1",
                ref,request.platform,request.env);
            if(sameEnvironment) {
                if(hasPaidOption) fail("PAID_REISSUE_UNEXPECTED");
                run("INSERT INTO requestItems VALUES(?,?,?)",ref,requestId,sameEnvironment.id);
                return {id:sameEnvironment.id,created:false};
            }
            let reissueIndex=0, paidInfo=null;
            if(latest) {
                if(order.exerciseFreeUntil===null) fail("REISSUE_WINDOW_DECISION");
                const used=reissues(ref);
                const freeUsed=freeReissuesUsed(ref);
                const freeEligible=freeUsed<2 && startedAt<order.exerciseFreeUntil;
                if(freeEligible) {
                    if(hasPaidOption) fail("PAID_REISSUE_UNEXPECTED");
                } else {
                    if(!hasPaidOption) fail("PAID_REISSUE_DECISION");
                    if(options.paidReissueCents!==PAID_REISSUE_CENTS) fail("PAID_REISSUE_AMOUNT");
                    if(typeof options.paymentRef!=="string" || !id.test(options.paymentRef)) fail("PAID_REISSUE_REF");
                    if(get("SELECT 1 AS used FROM paidReissues WHERE paymentRef=?",options.paymentRef))
                        fail("PAID_REISSUE_CONFLICT");
                    paidInfo={paymentRef:options.paymentRef,paidCents:options.paidReissueCents};
                }
                reissueIndex=used+1;
            } else if(hasPaidOption) {
                fail("PAID_REISSUE_UNEXPECTED");
            }
            const licenseId="simulation-"+crypto.randomUUID();
            const record={productId:product,licenseId,orderRef:ref,sku:order.sku,platform:request.platform,
                envKeyHash:request.env,entitledProductVersion:order.version,issuedAt:String(Math.floor(startedAt/1000)),
                purpose:"seller-order-simulation",issueKind:latest?"reissue":"initial",reissueIndex:String(reissueIndex)};
            const original=signLicense(record,keys[request.platform],request.platform);
            run("INSERT INTO originals VALUES(?,?,?,?,?,?,?)",licenseId,ref,request.platform,request.env,reissueIndex,startedAt,original);
            if(paidInfo) run("INSERT INTO paidReissues VALUES(?,?,?)",licenseId,paidInfo.paymentRef,paidInfo.paidCents);
            run("INSERT INTO requestItems VALUES(?,?,?)",ref,requestId,licenseId);
            return {id:licenseId,created:true,startedAt};
        });
        if(record.created) {
            const persistedAt=at();
            // Only the issuer that observed the original COMMIT may date that completion.
            if(persistedAt>=record.startedAt)
                transaction(()=>{
                    if(persistedAt>=observedHighWater(ref) && persistedAt>=globalHighWater()) {
                        advanceHighWater(persistedAt);
                        run("INSERT INTO persistence VALUES(?,?)",record.id,persistedAt);
                    }
                });
        }
        return transaction(()=>result(foundOriginal(ref,record.id)),false);
    }
    function recordSend(orderRef,licenseId,{ref,result}) {
        if(typeof ref!=="string" || !id.test(ref) || !["sent","failed"].includes(result)) fail("SEND_FORMAT");
        return transaction(()=>{
            const original=foundOriginal(orderRef,licenseId);
            const old=get("SELECT result,at FROM sends WHERE licenseId=? AND ref=?",licenseId,ref);
            if(old) {
                if(old.result!==result) fail("SEND_CONFLICT");
                return old;
            }
            const time=at();
            const observed=get("SELECT signedAt FROM persistence WHERE licenseId=?",licenseId)?.signedAt;
            if(time<(observed ?? original.startedAt) || time<globalHighWater()) fail("CLOCK_REVERSED");
            advanceHighWater(time);
            run("INSERT INTO sends VALUES(?,?,?,?)",licenseId,ref,result,time);
            return {result,at:time};
        });
    }
    function confirmBuyer(ref,licenseId) {
        return transaction(()=>{
            foundOriginal(ref,licenseId);
            const old=get("SELECT at FROM confirmations WHERE licenseId=?",licenseId);
            if(old) return old;
            const sent=get("SELECT MIN(at) AS at FROM sends WHERE licenseId=? AND result='sent'",licenseId).at;
            if(sent===null) fail("NOT_SENT");
            const time=at();
            if(time<sent || time<globalHighWater()) fail("CLOCK_REVERSED");
            advanceHighWater(time);
            run("INSERT INTO confirmations VALUES(?,?)",licenseId,time);
            return {at:time};
        });
    }
    function readOrder(ref) {
        const current=foundOrder(ref);
        const arrivals=all("SELECT ref,requestId,receivedAt,checkedAt,valid,reason FROM arrivals WHERE orderRef=? ORDER BY receivedAt,ref",ref)
            .map(row=>({...row,valid:Boolean(row.valid)}));
        const deliveries=all("SELECT s.* FROM sends s JOIN originals o ON o.id=s.licenseId WHERE o.orderRef=? ORDER BY s.at,s.ref",ref);
        const issued=all("SELECT * FROM originals WHERE orderRef=? ORDER BY startedAt,reissueIndex,platform",ref).map(row=>{
            const confirmation=get("SELECT at FROM confirmations WHERE licenseId=?",row.id)?.at ?? null;
            const sent=deliveries.filter(x=>x.licenseId===row.id);
            const delivery=confirmation!==null ? "confirmed" : sent.some(x=>x.result==="sent") ? "sent-unconfirmed"
                : sent.length ? "send-failed":"awaiting-send";
            const {original,...status}=result(row);
            return {id:row.id,platform:row.platform,reissueIndex:row.reissueIndex,delivery,buyerConfirmedAt:confirmation,...status};
        });
        return {order:current,arrivals,issued,deliveries,remainingFreeReissues:Math.max(0,2-freeReissuesUsed(ref)),paidReissuesCount:paidReissuesUsed(ref)};
    }
    return Object.freeze({register,receive,issue,recordSend,confirmBuyer,order:ref=>transaction(()=>readOrder(ref),false),exportOriginal:(ref,id)=>foundOriginal(ref,id).original,close:()=>db.close()});
}

module.exports={openSeller,PAID_REISSUE_CENTS,freeWindowEnd};
