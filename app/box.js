/* 노션 없이 쓰는 사람의 내역을 보관하는 곳. 사람마다 저장 공간(Box)이 따로 있다.
   - 내역과 설정은 암호화된 글자로만 저장한다. 푸는 열쇠는 사용자의 코드에서 나오고, 코드는 여기로 오지 않는다.
   - 단축어가 보낸 알림만 잠깐 원문으로 들어온다. 받자마자 공개키로 잠그고 원문은 저장하지도, 기록에 남기지도 않는다.
   - 단축어 주소에 든 열쇠로는 내역을 추가만 할 수 있고 읽을 수 없다.
   - 푸시 알림을 켠 사람만 알림 받을 주소와 켜 둔 종류를 저장한다. 끄면 지운다. */
import{DurableObject}from"cloudflare:workers";
import{allowed,newKey,send}from"./push.js";
import"./public/parser.js"; // 결제 알림인지 가리는 데만 쓴다
const MAX_ROWS=20000,KEEP_GONE=30*864e5,PAGE=300;
const out=(status,o)=>new Response(JSON.stringify(o),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
/* 푸시 알림의 때. 월요일 아침 8시 30분, 끊김 알림은 마지막 알림 3일 뒤. 한밤중이면 아침 10시로 미룬다 (한국 시간) */
const DAY=864e5,KST=9*36e5,KINDS=["pay","week","quiet"],MAX_PUSH=5;
export const monday=t=>{const k=t+KST,d=Math.floor(k/DAY),x=(d+3)%7;let m=(d-x)*DAY+8.5*36e5;if(m<=k)m+=7*DAY;return m-KST};
export const quietAt=last=>{const k=last+3*DAY+KST,h=k%DAY/36e5,d=Math.floor(k/DAY)*DAY;return(h<9?d+10*36e5:h>=21?d+DAY+10*36e5:k)-KST};
const enc=new TextEncoder(),b64=u=>{let s="";for(const x of u)s+=String.fromCharCode(x);return btoa(s)};
const sha=async s=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)))].map(x=>x.toString(16).padStart(2,"0")).join("");

export class Box extends DurableObject{
  constructor(ctx,env){super(ctx,env);this.sql=ctx.storage.sql}
  // 없는 주소로 온 요청 때문에 빈 저장 공간이 생기지 않도록, 표는 create 에서만 만든다
  info(){return this.sql.exec("SELECT 1 FROM sqlite_master WHERE name='box'").toArray().length?this.sql.exec("SELECT * FROM box").toArray()[0]||null:null}
  can(kind,hash){const b=this.info();return !!b&&b[kind]===hash}
  create(b){
    if(this.info())return false;
    this.sql.exec("CREATE TABLE box(read TEXT,add_ TEXT,pub TEXT,priv TEXT,meta TEXT,last INTEGER)");
    this.sql.exec("CREATE TABLE rows(id TEXT PRIMARY KEY,at INTEGER,data TEXT,rev INTEGER,gone INTEGER)");
    this.sql.exec("CREATE INDEX rows_at ON rows(at,id)");
    this.sql.exec("INSERT INTO box VALUES(?,?,?,?,NULL,NULL)",b.read,b.add_,b.pub,b.priv);return true}
  open(read){const b=this.info();return b&&b.read===read?{pub:b.pub,priv:b.priv,meta:b.meta,last:b.last&&Math.abs(b.last),bad:b.last<0}:null}
  door(add_){const b=this.info();return b&&b.add_===add_?b.pub:null}
  // 마지막으로 알림이 온 시각. 내용이나 모양이 잘못됐으면 음수로 적어 앱에서 알려준다
  async seen(ok){
    const was=Math.abs(this.info().last||0);this.sql.exec("UPDATE box SET last=?",ok?Date.now():-Date.now());
    if(this.subs().length&&(!was||was===this.sql.exec("SELECT * FROM timer").toArray()[0]?.quiet))await this.plan()} // 처음 왔거나 끊겼다가 다시 왔을 때만 끊김 예약을 새로 잡는다
  insert(id,data){
    // 알림마다 전체를 훑지 않게, 지운 줄만 모은 색인을 쓰고 줄 번호가 한도를 넘었을 때만 센다
    this.sql.exec("CREATE INDEX IF NOT EXISTS rows_gone ON rows(gone) WHERE gone IS NOT NULL");
    this.sql.exec("DELETE FROM rows WHERE gone<?",Date.now()-KEEP_GONE);
    if(this.sql.exec("SELECT max(rowid) n FROM rows").one().n>=MAX_ROWS&&this.sql.exec("SELECT count(*) n FROM rows").one().n>=MAX_ROWS)return null;
    const at=Date.now();this.sql.exec("INSERT INTO rows VALUES(?,?,?,1,NULL)",id,at,data);return{id,at,rev:1}}
  list(since,at,id){
    const r=this.sql.exec("SELECT id,at,data,rev FROM rows WHERE gone IS NULL AND at>=? AND (at<? OR (at=? AND id<?)) ORDER BY at DESC,id DESC LIMIT ?",since,at,at,id,PAGE+1).toArray();
    return{rows:r.slice(0,PAGE),more:r.length>PAGE}}
  one(id){return this.sql.exec("SELECT id,at,data,rev FROM rows WHERE id=?",id).toArray()[0]||null}
  put(id,data,rev){return this.sql.exec("UPDATE rows SET data=?,rev=rev+1 WHERE id=? AND rev=?",data,id,rev).rowsWritten>0}
  gone(id,on){return this.sql.exec("UPDATE rows SET gone=? WHERE id=?",on?Date.now():null,id).rowsWritten>0}
  // was 는 고치기 전에 읽은 값. 그 사이 다른 기기가 바꿨으면 덮어쓰지 않는다
  meta(data,was){if(was!==undefined&&was!==this.info().meta)return false;this.sql.exec("UPDATE box SET meta=?",data);return true}
  async wipe(){await this.ctx.storage.deleteAlarm();await this.ctx.storage.deleteAll()}

  /* ---------- 푸시 알림 ---------- */
  subs(){return this.sql.exec("SELECT 1 FROM sqlite_master WHERE name='push'").toArray().length?this.sql.exec("SELECT * FROM push").toArray():[]}
  async subscribe(s){
    this.sql.exec("CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY,p256dh TEXT,auth TEXT,kinds TEXT,at INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS timer(week INTEGER,quiet INTEGER)");
    if(!s.kinds)this.sql.exec("DELETE FROM push WHERE endpoint=?",s.endpoint);
    else{
      this.sql.exec("INSERT INTO push VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,kinds=excluded.kinds,at=excluded.at",s.endpoint,s.p256dh,s.auth,s.kinds,Date.now());
      this.sql.exec("DELETE FROM push WHERE endpoint NOT IN(SELECT endpoint FROM push ORDER BY at DESC LIMIT ?)",MAX_PUSH)}
    await this.plan()}
  /* 다음에 깨어날 때를 정한다. timer.week 는 다음 월요일, timer.quiet 는 이미 알린 끊김의 마지막 알림 시각 */
  async plan(){
    const on=k=>this.subs().some(s=>s.kinds.split(",").includes(k)),old=this.sql.exec("SELECT * FROM timer").toArray()[0],last=Math.abs(this.info()?.last||0);
    const week=on("week")?(old?.week>Date.now()?old.week:monday(Date.now())):null,quiet=old?.quiet||0,q=on("quiet")&&last&&last!==quiet?Math.max(quietAt(last),Date.now()+1e3):null;
    this.sql.exec("DELETE FROM timer");this.sql.exec("INSERT INTO timer VALUES(?,?)",week,quiet);
    const t=Math.min(week||9e15,q||9e15);if(t<9e15)await this.ctx.storage.setAlarm(t);else await this.ctx.storage.deleteAlarm()}
  async alarm(){
    if(!this.info()||!this.subs().length)return;
    const now=Date.now(),t=this.sql.exec("SELECT * FROM timer").toArray()[0]||{},last=Math.abs(this.info().last||0),due=[];
    if(t.week&&t.week<=now)due.push("week");
    if(last&&last!==t.quiet&&quietAt(last)<=now){due.push("quiet");this.sql.exec("UPDATE timer SET quiet=?",last)}
    await this.plan(); // 다시 실행돼도 같은 알림을 두 번 보내지 않게, 보내기 전에 다음 때부터 정한다
    for(const k of due)await this.push({k})}
  async push(data,only){
    const L=this.subs().filter(s=>only?s.endpoint===only:s.kinds.split(",").includes(data.k));if(!L.length)return[];
    const key=await this.env.BOX.get(this.env.BOX.idFromName("push-key")).pushKey();
    return Promise.all(L.map(async s=>{const r=await send(key,s,data);if(r==="gone")this.sql.exec("DELETE FROM push WHERE endpoint=?",s.endpoint);return r}))}
  /* 푸시 서버에 보여주는 이 앱의 서명 열쇠. 모든 사람이 하나를 함께 쓰고, 이름이 "push-key" 인 저장 공간에만 둔다 */
  async pushKey(){
    return this.key??=await this.ctx.blockConcurrencyWhile(async()=>{
      let k=await this.ctx.storage.get("key");if(!k){k=await newKey();await this.ctx.storage.put("key",k)}return k})}
}

/* 공개키로 잠근다. app/public/box.js 의 unseal 과 짝이다 */
async function seal(pub,id,text){
  const P={name:"ECDH",namedCurve:"P-256"},to=await crypto.subtle.importKey("raw",Uint8Array.from(atob(pub),c=>c.charCodeAt(0)),P,false,[]);
  const me=await crypto.subtle.generateKey(P,true,["deriveBits"]),mine=new Uint8Array(await crypto.subtle.exportKey("raw",me.publicKey));
  const bits=await crypto.subtle.deriveBits({name:"ECDH",public:to},me.privateKey,256),h=await crypto.subtle.importKey("raw",bits,"HKDF",false,["deriveKey"]);
  const k=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:mine,info:enc.encode("row")},h,{name:"AES-GCM",length:256},false,["encrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12)),ct=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(id)},k,enc.encode(text)));
  const all=new Uint8Array(77+ct.length);all.set(mine);all.set(iv,65);all.set(ct,77);return"p."+b64(all)}

/* 단축어가 보낸 "앱|제목|본문". 노션용 단축어와 같은 방법으로 나눈다 */
async function parts(raw,type){
  let t=raw;
  if(/^multipart\/form-data/i.test(type))try{t=[...(await new Response(raw,{headers:{"content-type":type}}).formData()).values()].find(v=>typeof v==="string")??""}catch{}
  else try{const j=JSON.parse(raw);if(typeof j==="string")t=j;else if(j&&typeof j==="object")t=typeof j.text==="string"?j.text:Object.values(j).find(v=>typeof v==="string")??""}catch{}
  const ok=t.includes("|"); // 본문만 넣은 알림도 버리지 않고 저장하되, 모양이 다르다고 표시한다
  t=(ok?t:t.trim()&&"|"+t).replace(/[\n\r\t"\\]+/g," | ");
  const i=t.indexOf("|");return{ok,app:(i<0?t:t.slice(0,i)).trim().slice(0,100),body:(i<0?"":t.slice(i+1)).trim().slice(0,2000)}}

const KEY=/^([0-9a-f]{32})\.([0-9a-f]{32,64})$/,ROW=/^rows\/([0-9a-f]{32})$/,DATA=/^k\.[A-Za-z0-9+/=]{20,30000}$/,B64=/^[A-Za-z0-9+/=]{40,1000}$/;
const slow=async(l,key)=>l?!(await l.limit({key})).success:false;
export async function box(req,env,url,ctx){
  const path=url.pathname.slice(5),m=req.method,origin=req.headers.get("origin");
  if(origin&&origin!==url.origin)return out(403,{message:"다른 사이트에서 온 요청"});
  if(+req.headers.get("content-length")>3e5)return out(413,{message:"너무 큰 요청"});
  const at=k=>env.BOX.get(env.BOX.idFromName(k));
  if(path.startsWith("add/")){
    const k=path.slice(4).match(KEY);if(!k||m!=="POST")return out(404,{message:"없는 주소"});
    if(await slow(env.ADD_LIMIT,k[1]))return out(429,{message:"요청이 많음"});
    const b=at(k[1]),pub=await b.door(await sha(k[2]));if(!pub)return out(404,{message:"없는 주소"});
    const raw=await req.text();if(raw.length>2e4)return out(413,{message:"너무 큰 요청"});
    const p=await parts(raw,req.headers.get("content-type")||"");
    if(p.body.replace(/[|\s]/g,"")){const id=crypto.randomUUID().replace(/-/g,"");if(!await b.insert(id,await seal(pub,id,JSON.stringify({"앱":p.app||"알림","알림 원문":p.body}))))return out(507,{message:"저장 공간이 가득 참"});
      const t=Parser.text(p.body,new Date());if(!t.ignored&&(t.amount!==null||t.foreign))ctx.waitUntil(b.push({k:"pay",id}).catch(()=>{}))}
    else if(!p.ok){await b.seen(false);return out(400,{message:"내용이 비어 있음. 본문의 text 값에 앱|제목|본문 텍스트를 넣어 주세요"})}
    await b.seen(p.ok);return out(200,{ok:true})}
  const k=(req.headers.get("x-box")||"").match(KEY);if(!k)return out(401,{message:"코드 없음"});
  const b=at(k[1]),read=await sha(k[2]);
  let body={};if(m!=="GET"&&m!=="DELETE"){const t=await req.text();if(t.length>3e5)return out(413,{message:"너무 큰 요청"});try{body=JSON.parse(t)||{}}catch{return out(400,{message:"잘못된 요청"})}}
  if(m==="POST"&&path==="new"){
    if(await slow(env.NEW_LIMIT,req.headers.get("cf-connecting-ip")||"-"))return out(429,{message:"요청이 많음"});
    if(!/^[0-9a-f]{64}$/.test(body.add)||!B64.test(body.pub)||!DATA.test(body.priv))return out(400,{message:"잘못된 요청"});
    return await b.create({read,add_:body.add,pub:body.pub,priv:body.priv})?out(200,{ok:true}):out(409,{message:"이미 있음"})}
  if(m==="GET"&&path==="info"){const i=await b.open(read);return i?out(200,i):out(401,{message:"없는 코드"})}
  if(!await b.can("read",read))return out(401,{message:"없는 코드"});
  if(m==="GET"&&path==="rows"){const q=url.searchParams,c=(q.get("cursor")||"").match(/^(\d{1,15})\.([0-9a-f]{32})$/);return out(200,await b.list(+q.get("since")||0,c?+c[1]:9e15,c?c[2]:""))}
  if(m==="POST"&&path==="rows"){if(!/^[0-9a-f]{32}$/.test(body.id)||!DATA.test(body.data))return out(400,{message:"잘못된 요청"});if(await b.one(body.id))return out(409,{message:"이미 있음"});const r=await b.insert(body.id,body.data);return r?out(200,r):out(507,{message:"저장 공간이 가득 참"})}
  if(m==="PUT"&&path==="meta"){if(!/^k\.[A-Za-z0-9+/=]{20,280000}$/.test(body.data))return out(400,{message:"잘못된 요청"});return await b.meta(body.data,body.was)?out(200,{ok:true}):out(409,{message:"다른 곳에서 먼저 고침"})}
  if(m==="GET"&&path==="push")return out(200,{key:(await at("push-key").pushKey()).pub});
  if(m==="POST"&&path==="push"){
    if(await slow(env.ADD_LIMIT,"p"+k[1]))return out(429,{message:"요청이 많음"});
    const s=body,kinds=Array.isArray(s.kinds)?KINDS.filter(x=>s.kinds.includes(x)).join(","):"";
    if(typeof s.endpoint!=="string"||!allowed(s.endpoint,env.PUSH_TEST)||kinds&&(!/^[A-Za-z0-9_-]{87}$/.test(s.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(s.auth)))return out(400,{message:"잘못된 요청"});
    await b.subscribe({endpoint:s.endpoint,p256dh:s.p256dh,auth:s.auth,kinds});
    return out(200,{ok:true,sent:s.hello&&kinds?(await b.push({k:"hello"},s.endpoint))[0]:undefined})}
  if(m==="DELETE"&&path==="all"){await b.wipe();return out(200,{ok:true})}
  const id=path.match(ROW)?.[1];if(!id)return out(404,{message:"없는 주소"});
  if(m==="GET"){const r=await b.one(id);return r?out(200,r):out(404,{message:"없는 내역"})}
  if(m==="PATCH"&&typeof body.gone==="boolean")return await b.gone(id,body.gone)?out(200,{ok:true}):out(404,{message:"없는 내역"});
  if(m==="PATCH"&&DATA.test(body.data)&&Number.isInteger(body.rev))return await b.put(id,body.data,body.rev)?out(200,{ok:true}):out(409,{message:"다른 곳에서 먼저 고침"});
  return out(400,{message:"잘못된 요청"})}
