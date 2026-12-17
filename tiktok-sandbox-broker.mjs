/**
 * Optional middleware for the EXISTING Sync30 HTTPS Express service.
 * Test-only TikTok Web Login Kit / Content Posting inbox Upload OAuth.
 * No Direct Post, scheduling, token refresh, persistent token or new service.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const PREFIX="/tiktok-sandbox", AUTH="https://www.tiktok.com/v2/auth/authorize/";
const TOKEN="https://open.tiktokapis.com/v2/oauth/token/";
const SCOPE="user.info.basic,video.upload", TTL=600_000, MAX=32;
const sha=s=>createHash("sha256").update(s,"ascii").digest("hex");
const random=()=>randomBytes(32).toString("base64url");
const safeEqual=(a,b)=>typeof a==="string"&&typeof b==="string"&&
    Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function validRedirect(raw){
    try{
        const u=new URL(raw);
        return u.protocol==="https:"&&u.hostname&&(!u.port||u.port==="443")&&
            !u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===PREFIX+"/callback";
    }catch{return false;}
}
function reply(res,status,data,html=false){
    res.set("Cache-Control","no-store");
    res.set("Referrer-Policy","no-referrer");
    res.set("X-Content-Type-Options","nosniff");
    res.set("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'");
    return html?res.status(status).type("html").send(data):res.status(status).json(data);
}
async function exchangeOfficial(code,{clientKey,clientSecret,redirectUri}){
    const body=new URLSearchParams({client_key:clientKey,client_secret:clientSecret,
        code,grant_type:"authorization_code",redirect_uri:redirectUri});
    const response=await fetch(TOKEN,{method:"POST",body,redirect:"error",cache:"no-store",
        signal:AbortSignal.timeout(20000),
        headers:{"Content-Type":"application/x-www-form-urlencoded"}});
    if(!response.ok||!response.body)throw Error("provider_denied");
    const reader=response.body.getReader();
    const chunks=[];let total=0;
    try{
        for(;;){
            const {done,value}=await reader.read();if(done)break;
            total+=value.byteLength;if(total>65536)throw Error("oversized_response");
            chunks.push(Buffer.from(value));
        }
    }finally{await reader.cancel().catch(()=>{});}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function createTikTokSandboxHandler({sandbox=false,clientKey,clientSecret,redirectUri,exchange,clock=Date.now}={}){
    if(!sandbox||!clientKey||!clientSecret||!validRedirect(redirectUri))
        throw Error("sandbox_configuration_required");
    const sessions=new Map();
    const tokenExchange=exchange??(code=>exchangeOfficial(code,{clientKey,clientSecret,redirectUri}));
    function purge(){const now=clock();for(const [id,s] of sessions){if(s.expires<=now)sessions.delete(id);}}
    return async function handler(req,res,next){
        const path=req.path,method=req.method;
        if(!path?.startsWith(PREFIX+"/"))return next();
        purge();
        if(method==="GET"&&path===PREFIX+"/callback"){
            // Never disclose or log the code, state, token, or provider error.
            const query=req.query??{},state=query.state,code=query.code;
            const s=typeof state==="string"&&[...sessions.values()].find(x=>safeEqual(x.state,state)&&!x.exchanging&&!x.result);
            if(!s)return reply(res,400,"<!doctype html><meta charset=utf-8><title>TikTok test</title><p>Session invalide ou expirée. Retourne dans Cut.</p>",true);
            s.exchanging=true;
            let result={state:"denied",mode:"sandbox"};
            if(typeof code==="string"&&code.length>0&&code.length<=4096&&!query.error){
                try{
                    const t=await tokenExchange(code);
                    const scope=typeof t?.scope==="string"?t.scope:"";
                    const scopes=new Set(scope.split(/[, ]+/));
                    const expires=Number(t?.expires_in);
                    if(!t?.error&&typeof t?.access_token==="string"&&t.access_token.length>0&&
                       t.access_token.length<=8192&&typeof t.open_id==="string"&&t.open_id.length>0&&t.open_id.length<=256&&
                       scopes.has("user.info.basic")&&scopes.has("video.upload")&&Number.isFinite(expires)&&expires>=60){
                        result={state:"authorized",mode:"sandbox",access_token:t.access_token,
                            open_id:t.open_id,scope,expires_in:Math.min(3600,Math.floor(expires))};
                    }
                }catch{/* provider refused; no raw error or credentials in logs */}
            }
            if(s.expires>clock())s.result=result;
            return reply(res,200,"<!doctype html><meta charset=utf-8><title>TikTok test</title><p>Retourne dans Cut pour vérifier l’autorisation. Tu peux fermer cette page.</p>",true);
        }
        if(method!=="POST"||![PREFIX+"/start",PREFIX+"/poll"].includes(path))
            return reply(res,404,{error:"not_found"});
        const body=req.body;
        if(!body||typeof body!=="object"||Array.isArray(body)||JSON.stringify(body).length>4096)
            return reply(res,400,{error:"invalid_request"});
        if(path.endsWith("/start")){
            if(typeof body.challenge!=="string"||!/^[0-9a-f]{64}$/.test(body.challenge))
                return reply(res,400,{error:"invalid_challenge"});
            if(sessions.size>=MAX)return reply(res,429,{error:"sandbox_busy"});
            const sid=random(),state=random();
            sessions.set(sid,{challenge:body.challenge,state,expires:clock()+TTL,exchanging:false,result:null});
            const url=new URL(AUTH);
            url.search=new URLSearchParams({client_key:clientKey,scope:SCOPE,response_type:"code",
                redirect_uri:redirectUri,state,disable_auto_auth:"1"}).toString();
            return reply(res,200,{mode:"sandbox",session_id:sid,authorization_url:url.href});
        }
        const {session_id:id,verifier}=body;
        if(typeof id!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(id)||
           typeof verifier!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(verifier))
            return reply(res,400,{error:"invalid_session"});
        const s=sessions.get(id);
        if(!s||!safeEqual(s.challenge,sha(verifier)))return reply(res,404,{error:"invalid_session"});
        if(!s.result)return reply(res,200,{state:"pending",mode:"sandbox"});
        const result=s.result;sessions.delete(id); // Tokens can be claimed only once.
        return reply(res,200,result);
    };
}
export function installTikTokSandbox(app,env=process.env,parseJson){
    if(env.TIKTOK_SANDBOX_ENABLED!=="1")return false;
    try{
        const handler=createTikTokSandboxHandler({sandbox:true,clientKey:env.TIKTOK_SANDBOX_CLIENT_KEY,
            clientSecret:env.TIKTOK_SANDBOX_CLIENT_SECRET,redirectUri:env.TIKTOK_SANDBOX_REDIRECT_URI});
        app.use((req,res,next)=>{
            if(!req.path?.startsWith(PREFIX+"/"))return next();
            const run=()=>Promise.resolve(handler(req,res,next)).catch(()=>reply(res,500,{error:"sandbox_error"}));
            if(parseJson&&req.method==="POST")return parseJson(req,res,error=>{
                if(error)return reply(res,400,{error:"invalid_request"});
                return run();
            });
            return run();
        });
        return true;
    }catch{
        // Fail closed without interrupting existing Sync30 endpoints.
        return false;
    }
}
