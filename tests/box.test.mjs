/* 노션 없이 쓰는 서버(app/box.js) 시험. 먼저 다른 창에서 npx wrangler dev 를 켠 뒤 실행한다.
   BOX_URL=http://localhost:8787 node --test tests/box.test.mjs   (예시는 모두 지어낸 것) */
import{test}from"node:test";import assert from"node:assert/strict";import{randomBytes,createHash}from"node:crypto";
const U=process.env.BOX_URL,h=n=>randomBytes(n).toString("hex"),sha=s=>createHash("sha256").update(s).digest("hex"),skip=!U&&"BOX_URL 이 없음";
const D="k."+Buffer.from("x".repeat(40)).toString("base64");
const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]),pub=Buffer.from(await crypto.subtle.exportKey("raw",pair.publicKey)).toString("base64");
const B={id:h(16),read:h(32),add:h(16)};
const call=async(m,p,body,k=B.id+"."+B.read,head={})=>{const r=await fetch(U+"/box/"+p,{method:m,headers:{"x-box":k,...head},body:body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body)});return{s:r.status,j:await r.json()}};
const add=(t,k=B.id+"."+B.add)=>call("POST","add/"+k,t,"");
const T=(n,f)=>test(n,{skip},f);
T("만들기 전에는 아무것도 안 된다",async()=>{assert.equal((await call("GET","info")).s,401);assert.equal((await add("예시카드|승인|4,500원 예시카페")).s,404)});
T("한 번만 만들 수 있다",async()=>{const b={add:sha(B.add),pub,priv:D};assert.equal((await call("POST","new",b)).s,200);assert.equal((await call("POST","new",b)).s,409)});
T("알림은 잠겨서 저장된다",async()=>{
  for(const t of["예시카드|승인|4,500원\n예시카페",JSON.stringify({text:"예시은행|출금|9,000원 예시분식"})])assert.equal((await add(t)).s,200);
  const{j}=await call("GET","rows?since=0");assert.equal(j.rows.length,2);assert.ok(j.rows.every(r=>r.data.startsWith("p.")));assert.ok(!JSON.stringify(j).includes("예시"))});
T("빈 알림은 시각만 남긴다",async()=>{assert.equal((await add("||")).s,200);assert.equal((await call("GET","rows")).j.rows.length,2);assert.ok((await call("GET","info")).j.last>0)});
T("모양이 다른 알림은 알려준다",async()=>{
  const n=async()=>(await call("GET","rows")).j.rows.length,bad=async()=>(await call("GET","info")).j.bad,a=await n();
  for(const t of["","{}",JSON.stringify({text:""})]){assert.equal((await add(t)).s,400);assert.equal(await bad(),true)}assert.equal(await n(),a);
  assert.equal((await add("||")).s,200);assert.equal(await bad(),false);
  assert.equal((await add(JSON.stringify({text:"4,500원 예시카페 승인"}))).s,200);assert.equal(await bad(),true);assert.equal(await n(),a+1);
  const f=new FormData();f.set("text","예시카드|승인|4,500원 예시카페");assert.equal((await fetch(U+"/box/add/"+B.id+"."+B.add,{method:"POST",body:f})).status,200);assert.equal(await bad(),false);assert.equal(await n(),a+2);
  for(const r of(await call("GET","rows")).j.rows.slice(0,2))await call("PATCH","rows/"+r.id,{gone:true})});
T("다른 기기가 먼저 바꾼 설정은 덮어쓰지 않는다",async()=>{
  const was=(await call("GET","info")).j.meta,E=D.slice(0,-4)+"eHh4";
  assert.equal((await call("PUT","meta",{data:D,was})).s,200);assert.equal((await call("PUT","meta",{data:E,was})).s,409);assert.equal((await call("GET","info")).j.meta,D);assert.equal((await call("PUT","meta",{data:E,was:D})).s,200)});
T("추가 열쇠로는 읽을 수 없고, 틀린 열쇠는 막힌다",async()=>{
  for(const k of[B.id+"."+B.add,B.id+"."+h(32),h(16)+"."+B.read])for(const[m,p,b]of[["GET","info"],["GET","rows"],["DELETE","all"],["PUT","meta",{data:D}]])assert.equal((await call(m,p,b,k)).s,401);
  assert.equal((await add("a|b|c",B.id+"."+h(16))).s,404);assert.equal((await call("GET","rows",undefined,"")).s,401)});
T("다른 사이트에서 온 요청은 막는다",async()=>assert.equal((await call("GET","rows",undefined,undefined,{origin:"https://example.com"})).s,403));
T("고치기가 겹치면 뒤의 것을 거절한다",async()=>{const r=(await call("GET","rows")).j.rows[0];assert.equal((await call("PATCH","rows/"+r.id,{rev:r.rev,data:D})).s,200);assert.equal((await call("PATCH","rows/"+r.id,{rev:r.rev,data:D})).s,409)});
T("지웠다가 되살린다",async()=>{const id=(await call("GET","rows")).j.rows[0].id;await call("PATCH","rows/"+id,{gone:true});assert.equal((await call("GET","rows")).j.rows.length,1);await call("PATCH","rows/"+id,{gone:false});assert.equal((await call("GET","rows")).j.rows.length,2)});
T("잠기지 않은 글자는 저장하지 않는다",async()=>{assert.equal((await call("POST","rows",{id:h(16),data:"4,500원"})).s,400);assert.equal((await call("PUT","meta",{data:"{}"})).s,400)});
T("많아도 빠짐없이 나눠 받는다",async()=>{await Promise.all(Array.from({length:320},()=>call("POST","rows",{id:h(16),data:D})));const ids=new Set();let c="";for(let i=0;i<5;i++){const{j}=await call("GET","rows?since=0"+(c&&"&cursor="+c));j.rows.forEach(r=>ids.add(r.id));if(!j.more)break;const z=j.rows.at(-1);c=z.at+"."+z.id}assert.equal(ids.size,322)});
T("모두 지우면 흔적이 없다",async()=>{assert.equal((await call("DELETE","all")).s,200);assert.equal((await call("GET","info")).s,401);assert.equal((await add("a|b|c")).s,404)});
