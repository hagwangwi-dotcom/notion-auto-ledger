/* 푸시 알림 시험. 실행: node --test tests/push.test.mjs   (예시는 모두 지어낸 것)
   서버까지 이어서 보려면 npx wrangler dev --var PUSH_TEST:http://localhost:9977 을 켠 뒤 BOX_URL=http://localhost:8787 을 앞에 붙인다 */
import{test}from"node:test";import assert from"node:assert/strict";import fs from"node:fs";import vm from"node:vm";import http from"node:http";import{randomBytes,createHash}from"node:crypto";
import{registerHooks}from"node:module";import{DatabaseSync}from"node:sqlite";
registerHooks({resolve:(s,c,n)=>s==="cloudflare:workers"?{url:"data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}",shortCircuit:true}:n(s,c)});
const{Box,monday,quietAt}=await import("../app/box.js"),{allowed,newKey,send}=await import("../app/push.js");
const S=crypto.subtle,E=new TextEncoder(),EC={name:"ECDH",namedCurve:"P-256"},b=u=>Buffer.from(u).toString("base64url"),kst=(...a)=>Date.UTC(...a)-9*36e5,DAY=864e5;

/* 푸시 서버 흉내. 받은 것을 표준대로 풀고 서명을 확인한다 */
async function device(){const k=await S.generateKey(EC,true,["deriveBits"]),pub=new Uint8Array(await S.exportKey("raw",k.publicKey)),auth=randomBytes(16);return{k,pub,auth,sub:e=>({endpoint:e,p256dh:b(pub),auth:b(auth)})}}
async function unwrap(d,req,body){
  const [,t,key]=req.headers.authorization.match(/^vapid t=(\S+), k=(\S+)$/),[h,c,s]=t.split(".");
  const ok=await S.verify({name:"ECDSA",hash:"SHA-256"},await S.importKey("raw",Buffer.from(key,"base64url"),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]),Buffer.from(s,"base64url"),E.encode(h+"."+c));
  const H=async(salt,k,info,n)=>new Uint8Array(await S.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},await S.importKey("raw",k,"HKDF",false,["deriveBits"]),n*8));
  const salt=body.subarray(0,16),from=body.subarray(21,86),ecdh=new Uint8Array(await S.deriveBits({name:"ECDH",public:await S.importKey("raw",from,EC,false,[])},d.k.privateKey,256));
  const ikm=await H(d.auth,ecdh,Buffer.concat([E.encode("WebPush: info\0"),d.pub,from]),32),k=await H(salt,ikm,E.encode("Content-Encoding: aes128gcm\0"),16),iv=await H(salt,ikm,E.encode("Content-Encoding: nonce\0"),12);
  const p=Buffer.from(await S.decrypt({name:"AES-GCM",iv},await S.importKey("raw",k,"AES-GCM",false,["decrypt"]),body.subarray(86)));assert.equal(p.at(-1),2);
  return{ok,claim:JSON.parse(Buffer.from(c,"base64url")),data:JSON.parse(p.subarray(0,-1)),raw:p.toString()}}
const listen=(port,on)=>new Promise(r=>{const s=http.createServer((q,a)=>{const c=[];q.on("data",x=>c.push(x));q.on("end",async()=>{a.statusCode=await on(q,Buffer.concat(c))||201;a.end()})}).listen(port,()=>r(s))});

test("월요일 아침 8시 30분을 고른다",()=>{
  assert.equal(monday(kst(2027,0,4,8,29)),kst(2027,0,4,8,30));assert.equal(monday(kst(2027,0,4,8,30)),kst(2027,0,11,8,30));assert.equal(monday(kst(2027,0,3,23,59)),kst(2027,0,4,8,30));assert.equal(monday(kst(2027,0,6,12)),kst(2027,0,11,8,30))});
test("끊김 알림은 3일 뒤, 한밤중이면 아침 10시",()=>{
  assert.equal(quietAt(kst(2027,0,4,13,5)),kst(2027,0,7,13,5));assert.equal(quietAt(kst(2027,0,4,2)),kst(2027,0,7,10));assert.equal(quietAt(kst(2027,0,4,23)),kst(2027,0,8,10))});
test("푸시 서버로만 보낸다",()=>{
  for(const u of["https://web.push.apple.com/abc","https://fcm.googleapis.com/fcm/send/x","https://updates.push.services.mozilla.com/wpush/v2/x"])assert.ok(allowed(u),u);
  for(const u of["http://web.push.apple.com/a","https://example.com/","https://web.push.apple.com.example.com/","https://notpush.apple.com/","https://web.push.apple.com:8443/","https://a@web.push.apple.com/","http://localhost:9977/x","x"])assert.ok(!allowed(u),u)});
test("표준대로 잠그고 서명한다",async()=>{
  const d=await device(),got=[];let code=201;const s=await listen(0,async(q,t)=>{got.push(await unwrap(d,q,t));return code}),u="http://localhost:"+s.address().port,key=await newKey();
  try{assert.equal(await send(key,d.sub(u+"/a"),{k:"pay",id:"0"}),"ok");assert.ok(got[0].ok);assert.equal(got[0].claim.aud,u);assert.deepEqual(got[0].data,{k:"pay",id:"0"});
    code=410;assert.equal(await send(key,d.sub(u+"/a"),{k:"week"}),"gone");code=500;assert.equal(await send(key,d.sub(u+"/a"),{k:"week"}),"fail")}finally{s.close()}
  assert.equal(await send(key,d.sub(u+"/a"),{k:"week"}),"fail")});

/* 서버 저장 공간(Box)을 흉내 내어 예약을 확인한다 */
function fake(t0){
  const db=new DatabaseSync(":memory:"),kv=new Map(),c={now:t0,alarm:null,sent:[]};
  const sql={exec(q,...a){const p=db.prepare(q),r=/^\s*SELECT/i.test(q)?p.all(...a):(p.run(...a),[]);return{toArray:()=>r,one:()=>r[0]}}};
  const x=new Box({storage:{sql,get:async k=>kv.get(k),put:async(k,v)=>{kv.set(k,v)},setAlarm:async t=>{c.alarm=t},deleteAlarm:async()=>{c.alarm=null},deleteAll:async()=>{}},blockConcurrencyWhile:f=>f()},{});
  x.push=async d=>{c.sent.push(d.k);return[]};x.create({read:"r",add_:"a",pub:"p",priv:"q"});return{x,c}}
test("끊김과 월요일 알림을 제때 한 번씩만 보낸다",async t=>{
  const T=kst(2027,0,5,13);t.mock.timers.enable({apis:["Date"],now:T});const{x,c}=fake(T),go=async to=>{c.now=to;t.mock.timers.setTime(to)},fire=async()=>{await go(c.alarm);await x.alarm()};
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"pay,week,quiet"});assert.equal(c.alarm,kst(2027,0,11,8,30));
  await x.seen(true);assert.equal(c.alarm,T+3*DAY); // 첫 알림이 오면 끊김을 예약한다
  await go(T+DAY);await x.seen(true);await fire();assert.deepEqual(c.sent,[]);assert.equal(c.alarm,T+4*DAY); // 그 사이 알림이 왔으면 미룬다
  await fire();assert.deepEqual(c.sent,["quiet"]);assert.equal(c.alarm,kst(2027,0,11,8,30));
  await fire();assert.deepEqual(c.sent,["quiet","week"]);assert.equal(c.alarm,kst(2027,0,18,8,30));await x.alarm();assert.equal(c.sent.length,2);
  await go(kst(2027,0,12,12));await x.seen(true);assert.equal(c.alarm,kst(2027,0,15,12)); // 다시 이어지면 끊김을 새로 예약한다
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"pay"});assert.equal(c.alarm,null);
  await x.subscribe({endpoint:"e",kinds:""});assert.equal(x.subs().length,0)});
test("기기는 다섯 대까지만 남긴다",async t=>{const{x}=fake(0);t.mock.timers.enable({apis:["Date"],now:1e12});for(let i=0;i<7;i++){t.mock.timers.tick(1e3);await x.subscribe({endpoint:"e"+i,p256dh:"k",auth:"a",kinds:"pay"})}assert.deepEqual(x.subs().map(s=>s.endpoint).sort(),["e2","e3","e4","e5","e6"])});

/* 받은 기기가 만드는 문구 */
const src=f=>fs.readFileSync(new URL("../app/public/"+f,import.meta.url),"utf8");
function phone(prefs,rows,fail){
  const out=[],on={},self={addEventListener:(k,f)=>on[k]=f,registration:{showNotification:async(t,o)=>out.push([t,o.body])}};
  const c=vm.createContext({self,setTimeout,Date,structuredClone,importScripts(...a){for(const f of a)if(f!=="seal.js")vm.runInContext(src(f),c)},
    Seal:{saved:{get:async()=>fail?null:{}},info:async()=>({}),prefs:async()=>prefs,opener:()=>async r=>r.o,call:async()=>({rows,more:false}),row:(r,o)=>({...o,url:"/#"+r.id,"기록 시각":new Date(r.at).toISOString()})}});
  vm.runInContext(src("sw.js"),c);return async d=>{let p;on.push({data:{json:()=>d},waitUntil:x=>p=x});await p;return out.at(-1)}}
const id=n=>String(n).padStart(32,"0"),R=(n,at,app,raw,o={})=>({id:id(n),at,o:{"앱":app,"알림 원문":raw,...o}});
test("결제 알림에 이번 달 쓴 돈과 남은 예산을 적는다",async t=>{
  const now=new Date(2027,0,20,12).getTime();t.mock.timers.enable({apis:["Date"],now});
  const L=[R(1,now,"예시카드","승인 | 4,500원 | 예시카페"),R(2,now-DAY,"예시카드","승인 | 32,000원 | 가나마트"),R(3,now-30*DAY,"예시카드","승인 | 99,000원 | 지난달가게"),R(4,now,"예시은행","출금 30,000원 | 예시페이 충전"),R(5,now,"예시카드","승인 USD 12.00 | EXAMPLE STORE"),R(6,now,"예시카드","승인 | 5,000원 | 뺀가게",{"합계 제외":"__YES__"})];
  const p=phone({budget:100000},L);
  assert.deepEqual(await p({k:"pay",id:id(1)}),["4,500원 · 예시카페","이번 달 36,500원 썼어요. 예산이 63,500원 남았어요."]);
  assert.match((await p({k:"pay",id:id(4)}))[1],/합계에서 뺐어요/);assert.match((await p({k:"pay",id:id(6)}))[1],/합계에서 뺐어요/);assert.equal((await p({k:"pay",id:id(5)}))[0],"금액을 적어 주세요");
  assert.equal((await phone({budget:30000},L)({k:"pay",id:id(1)}))[1],"이번 달 36,500원 썼어요. 예산을 6,500원 넘었어요.");
  assert.equal((await phone({},L)({k:"pay",id:id(1)}))[1],"이번 달 36,500원 썼어요.")});
test("월요일에는 지난주를 요약한다",async t=>{
  const now=new Date(2027,0,11,8,30).getTime();t.mock.timers.enable({apis:["Date"],now});const d=(n,h=12)=>new Date(2027,0,n,h).getTime();
  const p=phone({},[R(1,d(4,0),"예시카드","승인 | 10,000원 | 예시카페",{"돈 평가":"아까워요"}),R(2,d(10,23),"예시카드","승인 | 30,000원 | 가나마트"),R(3,d(3,23),"예시카드","승인 | 50,000원 | 가나마트"),R(4,d(11,1),"예시카드","승인 | 7,000원 | 예시카페")]);
  assert.deepEqual(await p({k:"week"}),["지난주에 40,000원 썼어요","그 전주보다 10,000원 덜 썼어요. 마트·편의점에 30,000원으로 가장 많이 썼어요. 아까운 돈은 10,000원이에요."]);
  assert.equal((await phone({},[])({k:"week"}))[0],"지난주에는 적힌 결제가 없어요")});
test("계산을 못 해도 알림은 띄운다",async()=>{const p=phone({},[],true);for(const k of["pay","week","quiet","hello","처음 보는 것"])assert.ok((await p({k,id:id(1)}))[0])});

/* 서버까지 이어서 */
const U=process.env.BOX_URL,local=/localhost|127\.0/.test(U||"");
test("켠 뒤 결제가 오면 푸시가 가고, 금액은 들어 있지 않다",{skip:!local&&"BOX_URL 이 없음"},async()=>{
  const d=await device(),got=[],s=await listen(9977,async(q,t)=>{got.push(await unwrap(d,q,t))}),h=n=>randomBytes(n).toString("hex"),B={id:h(16),read:h(32),add:h(16)},call=async(m,p,o,k=B.id+"."+B.read)=>{const r=await fetch(U+"/box/"+p,{method:m,headers:{"x-box":k},body:typeof o==="string"?o:o&&JSON.stringify(o)});return{s:r.status,j:await r.json()}};
  const add=t=>call("POST","add/"+B.id+"."+B.add,t,""),wait=async n=>{for(let i=0;i<40&&got.length<n;i++)await new Promise(r=>setTimeout(r,50));await new Promise(r=>setTimeout(r,150));assert.equal(got.length,n)};
  try{const kp=await S.generateKey(EC,true,["deriveBits"]),D="k."+Buffer.from("x".repeat(40)).toString("base64");
    await call("POST","new",{add:createHash("sha256").update(B.add).digest("hex"),pub:Buffer.from(await S.exportKey("raw",kp.publicKey)).toString("base64"),priv:D});
    const sub={...d.sub("http://localhost:9977/a"),kinds:["pay"]};
    assert.equal((await call("POST","push",sub,B.id+"."+B.add)).s,401);assert.equal((await call("POST","push",{...sub,endpoint:"https://example.com/x"})).s,400);assert.equal((await call("GET","push",undefined,"")).s,401);
    assert.equal((await call("GET","push")).j.key,(await call("GET","push")).j.key);
    assert.equal((await call("POST","push",{...sub,hello:true})).j.sent,"ok");await wait(1);assert.ok(got[0].ok);assert.deepEqual(got[0].data,{k:"hello"});
    await add("예시카드|승인|4,500원\n예시카페");await wait(2);assert.equal(got[1].data.k,"pay");assert.ok(!/4,?500|예시/.test(got[1].raw));assert.ok((await call("GET","rows")).j.rows.some(r=>r.id===got[1].data.id));
    for(const t of["||","예시은행|안내|인증번호 1234","예시은행|입금|5,000원 입금 홍길동"])await add(t);await wait(2);
    await call("POST","push",{...sub,kinds:[]});await add("예시카드|승인|1,500원\n예시분식");await wait(2)}
  finally{await call("DELETE","all");s.close()}});
