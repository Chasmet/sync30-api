import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createTikTokSandboxHandler,installTikTokSandbox} from "../tiktok-sandbox-broker.mjs";
const verifier="a".repeat(43), challenge=createHash("sha256").update(verifier,"ascii").digest("hex");
const config={sandbox:true,clientKey:"fake-sandbox",clientSecret:"not-a-real-secret",
    redirectUri:"https://sync30-api.onrender.com/tiktok-sandbox/callback"};
const sample={access_token:"fake-test-token",open_id:"test-id",scope:"user.info.basic,video.upload",
    expires_in:3600,refresh_token:"must-not-return"};
async function call(handler,path,{method="POST",body={},query={}}={}){
    const out={headers:{},code:0,body:null,next:false};
    const res={set(k,v){out.headers[k]=v;return this;},status(c){out.code=c;return this;},
        type(){return this;},send(x){out.body=x;return this;},json(x){out.body=x;return this;}};
    await handler({path,method,body,query},res,()=>{out.next=true;});return out;
}
async function start(h){
    const r=await call(h,"/tiktok-sandbox/start",{body:{challenge}});
    assert.equal(r.code,200);
    const url=new URL(r.body.authorization_url);
    assert.equal(url.host,"www.tiktok.com");assert.equal(url.searchParams.get("scope"),"user.info.basic,video.upload");
    assert.equal(url.searchParams.get("disable_auto_auth"),"1");
    assert.ok(!JSON.stringify(r.body).includes("not-a-real-secret"));
    return {id:r.body.session_id,state:url.searchParams.get("state")};
}
const poll=(h,id,v=verifier)=>call(h,"/tiktok-sandbox/poll",{body:{session_id:id,verifier:v}});
const callback=(h,state,code="sandbox-code")=>call(h,"/tiktok-sandbox/callback",{method:"GET",query:{state,code}});
test("existing endpoints untouched; configuration fails closed",async()=>{
    let n=0;const app={use(){n++;}};
    assert.equal(installTikTokSandbox(app,{}),false);
    assert.equal(installTikTokSandbox(app,{TIKTOK_SANDBOX_ENABLED:"1"}),false);
    assert.equal(n,0);
    const h=createTikTokSandboxHandler({...config,exchange:async()=>sample});
    assert.equal((await call(h,"/other")).next,true);
    assert.throws(()=>createTikTokSandboxHandler({...config,sandbox:false}));
    assert.throws(()=>createTikTokSandboxHandler({...config,redirectUri:"http://unsafe.test/tiktok-sandbox/callback"}));
});
test("OAuth state, wrong verifier, no leak and single-use claim",async()=>{
    let count=0;const h=createTikTokSandboxHandler({...config,exchange:async()=>{count++;return sample;}});
    const {id,state}=await start(h);
    assert.equal((await poll(h,id)).body.state,"pending");
    assert.equal((await poll(h,id,"b".repeat(43))).code,404);
    assert.equal((await callback(h,"incorrect")).code,400);
    const page=await callback(h,state);
    assert.equal(page.code,200);assert.ok(!page.body.includes(sample.access_token));
    assert.equal(page.headers["Cache-Control"],"no-store");
    const result=await poll(h,id);
    assert.equal(result.body.state,"authorized");assert.equal(result.body.open_id,"test-id");
    assert.ok(!("refresh_token" in result.body));assert.equal((await poll(h,id)).code,404);
    assert.equal((await callback(h,state)).code,400);assert.equal(count,1);
});
test("expired session cannot exchange or retrieve token",async()=>{
    let now=0,exchanges=0;
    const h=createTikTokSandboxHandler({...config,clock:()=>now,exchange:async()=>{exchanges++;return sample;}});
    const {id,state}=await start(h);now=600001;
    assert.equal((await callback(h,state)).code,400);
    assert.equal((await poll(h,id)).code,404);assert.equal(exchanges,0);
});
test("scope missing or provider denial fails closed",async()=>{
    for(const result of [{...sample,scope:"user.info.basic"},{error:"denied"}]){
        const h=createTikTokSandboxHandler({...config,exchange:async()=>result});
        const {id,state}=await start(h);await callback(h,state);
        const r=await poll(h,id);assert.deepEqual(r.body,{state:"denied",mode:"sandbox"});
    }
});
test("no publicly accessible posting or scheduling endpoint",async()=>{
    const h=createTikTokSandboxHandler({...config,exchange:async()=>sample});
    for(const path of ["/tiktok-sandbox/publish","/tiktok-sandbox/schedule","/tiktok-sandbox/direct-post"]){
        assert.equal((await call(h,path)).code,404);
    }
});
