/* 푸시 알림 시험. 실행: node --test tests/push.test.mjs   (예시는 모두 지어낸 것)
   서버까지 이어서 보려면 npx wrangler dev --var PUSH_TEST:http://localhost:9977 을 켠 뒤 BOX_URL=http://localhost:8787 을 앞에 붙인다 */
import{test}from"node:test";import assert from"node:assert/strict";import fs from"node:fs";import vm from"node:vm";import http from"node:http";import{randomBytes,createHash}from"node:crypto";
import{registerHooks}from"node:module";import{DatabaseSync}from"node:sqlite";
registerHooks({resolve:(s,c,n)=>s==="cloudflare:workers"?{url:"data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}",shortCircuit:true}:n(s,c)});
const{Box,monday,night}=await import("../app/box.js"),{allowed,newKey,send}=await import("../app/push.js");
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
test("저녁 9시를 고른다",()=>{
  assert.equal(night(kst(2027,0,4,20,59)),kst(2027,0,4,21));assert.equal(night(kst(2027,0,4,21)),kst(2027,0,5,21));assert.equal(night(kst(2027,0,4,0,1)),kst(2027,0,4,21))});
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
test("월요일 알림을 제때 한 번씩만 보낸다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:kst(2027,0,5,13)});const{x,c}=fake(0),go=to=>t.mock.timers.setTime(to),M=kst(2027,0,11,8,30);
  x.sql.exec("CREATE TABLE timer(week INTEGER,quiet INTEGER)"); // 처음 배포한 표에도 그대로 쓸 수 있다
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"pay,week"});assert.equal(c.alarm,M);
  go(M-DAY);await x.seen(true);await x.alarm();assert.deepEqual(c.sent,[]);assert.equal(c.alarm,M);
  go(M);await x.alarm();assert.deepEqual(c.sent,["week"]);assert.equal(c.alarm,M+7*DAY);await x.alarm();assert.equal(c.sent.length,1);
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"pay"});assert.equal(c.alarm,null);
  await x.subscribe({endpoint:"e",kinds:""});assert.equal(x.subs().length,0)});
test("저녁 9시에는 새 내역이 있는 날만 보내고, 월요일 알림과 섞이지 않는다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:kst(2027,0,8,13)});const{x,c}=fake(0),go=to=>t.mock.timers.setTime(to),N=d=>kst(2027,0,d,21);
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"judge,week"});assert.equal(c.alarm,N(8));
  x.sql.exec("INSERT INTO rows VALUES('a',?,'x',1,NULL)",Date.now());go(N(8));await x.alarm();assert.deepEqual(c.sent,["judge"]);assert.equal(c.alarm,N(9));
  go(N(9));await x.alarm();assert.equal(c.sent.length,1); // 새 내역이 없는 날
  x.sql.exec("INSERT INTO rows VALUES('b',?,'x',2,NULL)",Date.now()+1);x.sql.exec("INSERT INTO rows VALUES('c',?,'x',1,5)",Date.now()+1);go(N(10));await x.alarm();assert.equal(c.sent.length,1); // 이미 골랐거나 지운 내역뿐인 날
  assert.equal(c.alarm,kst(2027,0,11,8,30));go(c.alarm);await x.alarm();assert.deepEqual(c.sent,["judge","week"]);assert.equal(c.alarm,N(11));
  await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"week"});assert.equal(c.alarm,kst(2027,0,18,8,30))});
test("처음 배포한 표의 월요일 예약을 이어받는다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:kst(2027,0,8,13)});const{x,c}=fake(0),M=kst(2027,0,11,8,30);await x.subscribe({endpoint:"e",p256dh:"k",auth:"a",kinds:"pay,week"});
  x.sql.exec("DROP TABLE due");x.sql.exec("CREATE TABLE timer(week INTEGER)");x.sql.exec("INSERT INTO timer VALUES(?)",M);t.mock.timers.setTime(M);await x.alarm();assert.deepEqual(c.sent,["week"]);assert.equal(c.alarm,M+7*DAY)});
test("기기는 다섯 대까지만 남긴다",async t=>{const{x}=fake(0);t.mock.timers.enable({apis:["Date"],now:1e12});for(let i=0;i<7;i++){t.mock.timers.tick(1e3);await x.subscribe({endpoint:"e"+i,p256dh:"k",auth:"a",kinds:"pay"})}assert.deepEqual(x.subs().map(s=>s.endpoint).sort(),["e2","e3","e4","e5","e6"])});

/* 받은 기기가 만드는 문구 */
const src=f=>fs.readFileSync(new URL("../app/public/"+f,import.meta.url),"utf8");
function phone(prefs,rows,fail,skip,opened=[],taps=[]){
  const out=[],on={},self={clients:{matchAll:async()=>[],openWindow:async u=>{opened.push(u)}},addEventListener:(k,f)=>on[k]=f,registration:{showNotification:async(t,o)=>{out.push([t,o.body]);let w;on.notificationclick({notification:{data:o.data,close(){}},waitUntil:x=>w=x});await w}}};
  const c=vm.createContext({self,setTimeout,Date,structuredClone,importScripts(...a){for(const f of a)if(f!=="seal.js")vm.runInContext(src(f),c)},
    Seal:{saved:{get:async()=>fail?null:{},skip:async()=>skip,tap:async g=>{taps.push(g)}},info:async()=>({}),prefs:async()=>prefs,opener:()=>async r=>r.o,call:async()=>({rows,more:false}),row:(r,o)=>({...o,url:"/#"+r.id,"기록 시각":new Date(r.at).toISOString()})}});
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
test("저녁에는 아직 고르지 않은 결제를 알려준다",async t=>{
  const now=new Date(2027,0,20,21).getTime();t.mock.timers.enable({apis:["Date"],now});
  const L=[R(1,now-36e5,"예시카드","승인 | 4,500원 | 예시카페"),R(2,now-22*36e5,"예시카드","승인 | 32,000원 | 가나마트"),R(3,now-36e5,"예시카드","승인 | 9,000원 | 고른가게",{"돈 평가":"잘 썼어요"}),R(4,now-36e5,"예시카드","승인 | 50,000원 | 예시통신"),R(5,now-30*36e5,"예시카드","승인 | 70,000원 | 어제가게"),R(6,now-36e5,"예시은행","입금 80,000원 | 홍길동")],P={fixed:[{name:"예시통신"}]};
  assert.deepEqual(await phone(P,L)({k:"judge"}),["오늘 쓴 돈, 잘 썼나요?","가나마트 32,000원 등 2건을 ‘잘 썼어요’나 ‘아까워요’로 골라 보세요."]);
  assert.equal((await phone(P,L,false,[id(2)])({k:"judge"}))[1],"예시카페 4,500원 결제를 ‘잘 썼어요’나 ‘아까워요’로 골라 보세요.");
  assert.equal((await phone(P,L.slice(2))({k:"judge"}))[0],"오늘은 더 고를 결제가 없어요")});
test("예산의 80%와 전부를 넘긴 결제에서 한 번씩만 경고한다",async t=>{
  const now=new Date(2027,0,20,12).getTime();t.mock.timers.enable({apis:["Date"],now});const h=n=>now-n*36e5,C=(n,at,won)=>R(n,at,"예시카드",`승인 | ${won}원 | 예시카페`);
  const L=[C(1,h(9),"70,000"),C(2,h(8),"15,000"),C(3,h(7),"5,000"),C(4,h(6),"20,000"),C(5,h(5),"1,000")],say=(n,rows=L.slice(0,n))=>phone({budget:100000},rows)({k:"pay",id:id(n)});
  assert.equal((await say(1))[0],"70,000원 · 예시카페");
  assert.deepEqual(await say(2),["이번 달 예산의 80%를 넘게 썼어요","15,000원 · 예시카페. 예산이 15,000원 남았어요."]);
  assert.deepEqual(await say(3),["5,000원 · 예시카페","이번 달 90,000원 썼어요. 예산이 10,000원 남았어요."]);
  assert.deepEqual(await say(4),["이번 달 예산을 넘었어요","20,000원 · 예시카페. 예산을 10,000원 넘었어요."]);
  assert.equal((await say(5))[0],"1,000원 · 예시카페");
  const cash={id:id(6),at:h(8.5),o:{"앱":"직접 입력","금액 수정":12000,"가맹점 수정":"예시시장"}};assert.equal((await say(3,[L[0],cash,C(3,h(7),"5,000")]))[0],"이번 달 예산의 80%를 넘게 썼어요"); // 현금으로 넘은 것은 다음 결제 때 알린다
  assert.equal((await phone({},L)({k:"pay",id:id(4)}))[0],"20,000원 · 예시카페")});
test("월요일에는 지난주를 요약한다",async t=>{
  const now=new Date(2027,0,11,8,30).getTime();t.mock.timers.enable({apis:["Date"],now});const d=(n,h=12)=>new Date(2027,0,n,h).getTime();
  const p=phone({},[R(1,d(4,0),"예시카드","승인 | 10,000원 | 예시카페",{"돈 평가":"아까워요"}),R(2,d(10,23),"예시카드","승인 | 30,000원 | 가나마트"),R(3,d(3,23),"예시카드","승인 | 50,000원 | 가나마트"),R(4,d(11,1),"예시카드","승인 | 7,000원 | 예시카페")]);
  assert.deepEqual(await p({k:"week"}),["지난주에 40,000원 썼어요","그 전주보다 10,000원 덜 썼어요. 마트·편의점에 30,000원으로 가장 많이 썼어요. 아까운 돈은 10,000원이에요."]);
  assert.equal((await phone({},[])({k:"week"}))[0],"지난주에는 적힌 결제가 없어요")});
test("계산을 못 해도 알림은 띄운다",async()=>{const p=phone({},[],true);for(const k of["pay","judge","week","hello","처음 보는 것"])assert.ok((await p({k,id:id(1)}))[0])});

test("알림을 누르면 그 결제나 돌아보기가 열린다",async()=>{const go=[],tap=[],p=phone({},[],true,[],go,tap);for(const d of[{k:"pay",id:id(7)},{k:"pay"},{k:"judge"},{k:"week"},{k:"hello"}])await p(d);assert.deepEqual(go,["/#pay-"+id(7),"/","/#judge","/","/"]);assert.deepEqual(tap,["/#pay-"+id(7),"/#judge"])});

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
