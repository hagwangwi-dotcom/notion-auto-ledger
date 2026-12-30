/* 노션 없이 쓰기. 내역은 서버에 암호화해서 두고, 이 기기의 코드로만 푼다. 코드는 서버로 보내지 않는다.
   app.js 가 노션에 하던 요청(불러오기, 고치기, 추가, 지우기)을 그대로 받아 대신 처리한다. 서버 쪽은 app/box.js */
(()=>{
const $=id=>document.getElementById(id),ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{return null}};
const S=crypto.subtle,E=new TextEncoder(),D=new TextDecoder(),hex=u=>[...new Uint8Array(u)].map(x=>x.toString(16).padStart(2,"0")).join("");
const b64=u=>{let s="";for(const x of new Uint8Array(u))s+=String.fromCharCode(x);return btoa(s)},un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const fail=(code,status)=>Object.assign(new Error(code),{code,status}),EC={name:"ECDH",namedCurve:"P-256"};

/* 코드 하나에서 저장 위치, 읽기 열쇠, 추가 열쇠, 암호화 열쇠를 만든다 */
const ABC="abcdefghijkmnpqrstuvwxyz23456789",FORM=/^gb_[a-km-z2-9]{32}$/;
const newCode=()=>"gb_"+[...crypto.getRandomValues(new Uint8Array(32))].map(x=>ABC[x%32]).join("");
async function keys(code){
  const m=await S.importKey("raw",E.encode(code),"HKDF",false,["deriveBits","deriveKey"]),P=i=>({name:"HKDF",hash:"SHA-256",salt:new Uint8Array(0),info:E.encode(i)});
  const [id,read,add]=await Promise.all([["id",128],["read",256],["add",128]].map(async([i,n])=>hex(await S.deriveBits(P(i),m,n))));
  return{id,read,add,aes:await S.deriveKey(P("enc"),m,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}}
async function lock(aes,id,u){const iv=crypto.getRandomValues(new Uint8Array(12)),ct=new Uint8Array(await S.encrypt({name:"AES-GCM",iv,additionalData:E.encode(id)},aes,u)),a=new Uint8Array(12+ct.length);a.set(iv);a.set(ct,12);return"k."+b64(a)}
const open=(aes,id,s)=>{const a=un64(s.slice(2));return S.decrypt({name:"AES-GCM",iv:a.slice(0,12),additionalData:E.encode(id)},aes,a.slice(12))};
async function unseal(priv,id,s){
  const a=un64(s.slice(2)),mine=a.slice(0,65),bits=await S.deriveBits({name:"ECDH",public:await S.importKey("raw",mine,EC,false,[])},priv,256);
  const k=await S.deriveKey({name:"HKDF",hash:"SHA-256",salt:mine,info:E.encode("row")},await S.importKey("raw",bits,"HKDF",false,["deriveKey"]),{name:"AES-GCM",length:256},false,["decrypt"]);
  return S.decrypt({name:"AES-GCM",iv:a.slice(65,77),additionalData:E.encode(id)},k,a.slice(77))}

async function call(K,method,path,body){
  let r;try{r=await fetch("/box/"+path,{method,headers:{"x-box":K.id+"."+K.read,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined})}catch{throw fail("network",0)}
  if(r.ok)return r.json();
  throw fail({401:"needs_reauth",429:"rate_limited",507:"full"}[r.status]||(r.status<500?"tool_error":"upstream"),r.status)}

const code=ls("box")||"",has=FORM.test(code),mode=ls("mode"),on=has&&mode!=="notion"&&mode!=="start",notion=!!(ls("token")&&ls("db"));
/* 한쪽 연결만 지운다. 다른 쪽 가계부가 이 기기에 있으면 그대로 두고 그쪽으로 돌아간다 */
window.LEDGER_FORGET=w=>{const other=w==="box"?notion:has;if(!other){try{localStorage.clear()}catch{}if(w==="notion")ls("mode","notion");return}
  for(const k of w==="box"?["box","codeSaved","linkedBox","startingBox","rows:"+window.LEDGER_BOXROWS]:["startingNotion","token","db","schema","prefs","prefsBlock","rows:"+("collection://"+ls("db")).slice(-12)])ls(k,null);ls("mode",w==="box"?"notion":"box")};
window.LEDGER_BOX=on;
/* 알림 자동화가 들어 있는 공유용 단축어의 iCloud 링크 */
const SHORTCUT="https://www.icloud.com/shortcuts/32546f4de4994dc392aebb4e48f88585";
const address=K=>location.origin+"/box/add/"+K.id+"."+K.add;
let kp;const K=()=>kp??=keys(code);
let ip;const info=fresh=>{if(!ip||fresh){ip=(async()=>{const k=await K(),i=await call(k,"GET","info");i.key=await S.importKey("pkcs8",await open(k.aes,"priv",i.priv),EC,false,["deriveBits"]);return i})();ip.catch(()=>ip=null)}return ip};

if(on){
  window.LEDGER_DB="box"+code.slice(-9);window.LEDGER_BOXROWS=window.LEDGER_DB;
  const TEXT=["앱","알림 원문","가맹점 수정","메모","정산 대상","분류 나누기"],known=new Map();
  const read=async r=>{const s=r.data[0]==="p"?await unseal((await info()).key,r.id,r.data):await open((await K()).aes,r.id,r.data),o=JSON.parse(D.decode(s));known.set(r.id,{rev:r.rev,o});return o};
  const row=(r,o)=>{const x={...o,url:"/#"+r.id,"기록 시각":new Date(r.at).toISOString(),"작성자":""};for(const k of TEXT)if(x[k])x[k]=String(x[k]).replace(/\\/g,"\\\\");return x};
  const merge=(o,p)=>{const n={...o};for(const k in p)p[k]===null||p[k]===""?delete n[k]:n[k]=p[k];return n};
  const mcp={async callTool(_,tool,a){
    const k=await K();
    if(tool==="trash"){await call(k,"PATCH","rows/"+a.page_id,{gone:a.on});return{payload:{}}}
    if(tool==="notion-query-data-sources"){
      const since=new Date(a.data.filter.filters[0].value.value+"T00:00").getTime(),r=await call(k,"GET",`rows?since=${since}${a.data.start_cursor?"&cursor="+a.data.start_cursor:""}`),z=r.rows.at(-1);
      return{payload:{results:await Promise.all(r.rows.map(async x=>row(x,await read(x)))),has_more:r.more,next_cursor:r.more?z.at+"."+z.id:null}}}
    if(tool==="notion-update-page"){
      const id=a.page_id;
      for(let n=0;;n++){ // 다른 기기가 먼저 고쳤으면 새로 읽어서 합친다
        if(!known.has(id)||n)await read(await call(k,"GET","rows/"+id));
        const c=known.get(id),o=merge(c.o,a.properties);
        try{await call(k,"PATCH","rows/"+id,{rev:c.rev,data:await lock(k.aes,id,E.encode(JSON.stringify(o)))});known.set(id,{rev:c.rev+1,o});return{payload:{}}}catch(e){if(e.status!==409||n>2)throw e}}}
    const id=hex(crypto.getRandomValues(new Uint8Array(16))),o=merge({},a.pages[0].properties);
    await call(k,"POST","rows",{id,data:await lock(k.aes,id,E.encode(JSON.stringify(o)))});known.set(id,{rev:1,o});return{payload:{pages:[{id}]}}}};
  let was=null; // 마지막으로 읽은 설정. 저장할 때 함께 보내 다른 기기의 변경을 덮어쓰지 않게 한다
  const doc={
    async get(){const i=await info(true);was=i.meta;const d=i.meta?JSON.parse(D.decode(await open((await K()).aes,"meta",i.meta))):{};
      const f=ls("firstNames");if(f&&!d.names?.length){d.names=JSON.parse(f);await doc.set(d)}ls("firstNames",null);
      return{exists:true,data:()=>d,metadata:{}}},
    async set(n){const k=await K(),data=await lock(k.aes,"meta",E.encode(JSON.stringify(n)));await call(k,"PUT","meta",{data,was});was=data}};
  const use=window.claude.use,made={mcp,db:{doc:()=>doc},downloads:window.LEDGER_DOWNLOADS};
  window.claude={use:n=>Promise.resolve(made[n]||null)};
  navigator.storage?.persist?.().catch(()=>{})}

/* 코드와 단축어 주소를 보여주는 칸 */
const copyRow=(label,value,hide)=>{const l=document.createElement("label"),r=document.createElement("span"),i=document.createElement("input"),b=document.createElement("button");
  l.textContent=label;r.className="row copy";i.readOnly=true;i.value=value;if(hide)i.type="password";i.onfocus=()=>i.select();const saved=()=>{if(label==="내 코드")ls("codeSaved",value.slice(-9))};i.oncopy=saved;b.type="button";b.textContent="복사";
  b.onclick=async e=>{e.preventDefault();try{await navigator.clipboard.writeText(value);saved();b.textContent="복사했어요"}catch{i.focus();i.select();b.textContent="길게 눌러 복사"}setTimeout(()=>b.textContent="복사",2500)};
  r.append(i,b);l.append(r);return l};
const when=(t,bad)=>bad?when(t)+" 그런데 모양이 달라요. 텍스트가 앱|제목|본문 모양인지, text 값에 그 텍스트를 넣었는지 확인해 주세요.":t?new Date(t).toLocaleString("ko-KR",{month:"long",day:"numeric",hour:"numeric",minute:"2-digit"})+"에 받았어요.":"아직 받은 알림이 없어요.";

addEventListener("DOMContentLoaded",()=>{
  const why=e=>({needs_reauth:"이 코드로 만든 가계부가 없어요. 코드를 다시 확인해 주세요.",network:"인터넷에 연결되지 않았어요. 연결을 확인하고 다시 눌러 주세요.",rate_limited:"요청이 많아 잠시 막혔어요. 1분 뒤 다시 눌러 주세요.",storage:"이 브라우저가 저장을 막고 있어요. 개인정보 보호 모드를 끄고 다시 해 주세요."}[e.code]||"서버에서 응답을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.");
  const go=m=>{ls("mode",m);location.reload()},swap=$("modeSwap");
  if(on||notion&&mode!=="start"){swap.hidden=on&&!notion;swap.textContent=on?"노션 가계부로 바꾸기":has?"노션 없는 가계부로 바꾸기":"노션 없이 써 보기";swap.onclick=()=>go(on?"notion":has?"box":"start")}
  const only=m=>{for(const x of document.querySelectorAll("[data-only]"))x.hidden=x.dataset.only!==m};
  if(!on){
    if(notion&&mode!=="start"){ // 노션으로 쓰는 중
      only("notion");$("helpNotion").append(copyRow("노션 토큰",ls("token"),true),copyRow("가계부 표 링크","https://app.notion.com/p/"+ls("db")));return}
    let m=mode==="notion"?"notion":"box";const pane=()=>{const tip=!$("homeTip").hidden;$("cLead").textContent=tip?"아이폰 홈 화면에 추가하면 앱처럼 열 수 있어요.":"결제 알림을 달력, 통계, 예산으로 봐요.";$("boxStart").hidden=tip||m!=="box";$("notionStart").hidden=$("connectForm").hidden=$("cInfo").hidden=tip||m==="box"};
    if(notion)$("homeTip").hidden=true;$("homeSkip").onclick=()=>{$("homeTip").hidden=true;pane()};$("pcRow").append(copyRow("컴퓨터에서 열 주소",location.origin+"/"));
    $("modeBack").hidden=!notion;$("modeBack").onclick=()=>go("notion");
    const pick=v=>{m=v;pane();scrollTo(0,0)};$("toNotion").onclick=()=>pick("notion");$("fromNotion").onclick=()=>pick("box");pane();
    const err=t=>{$("boxErr").textContent=t},save=c=>{ls("box",c);if(ls("box")!==c)throw fail("storage");ls("mode","box");ls("startingBox","1");ls("codeSaved",null);ls("linkedBox",null)};
    const busy=async(b,fn)=>{err("");b.disabled=true;try{await fn()}catch(e){err(why(e))}b.disabled=false};
    $("boxNew").onclick=e=>busy(e.currentTarget,async()=>{
      const c=newCode(),k=await keys(c),p=await S.generateKey(EC,true,["deriveBits"]);
      await call(k,"POST","new",{add:hex(await S.digest("SHA-256",E.encode(k.add))),pub:b64(await S.exportKey("raw",p.publicKey)),priv:await lock(k.aes,"priv",new Uint8Array(await S.exportKey("pkcs8",p.privateKey)))});
      save(c);const n=$("bName").value.split(",").map(s=>s.trim()).filter(s=>s.length>1);if(n.length)ls("firstNames",JSON.stringify(n));
      $("modeBack").hidden=$("boxStart").hidden=true;$("homeTip").hidden=true;$("cTitle").textContent="거의 다 됐어요";$("cLead").textContent="코드를 저장하고 가계부를 열면, 결제 알림 연결로 바로 넘어가요.";
      $("boxCodeRow").append(copyRow("내 코드",c));$("boxSetup").hidden=false;scrollTo(0,0)});
    $("boxSaved").onchange=e=>{$("boxGo").disabled=!e.target.checked};$("boxGo").onclick=()=>{ls("codeSaved",ls("box").slice(-9));location.hash="help";location.reload()};
    $("boxJoin").onsubmit=e=>{e.preventDefault();const c=$("boxCode").value.trim();if(!FORM.test(c)){err("코드는 gb_ 로 시작하고 모두 35글자예요. 다시 확인해 주세요.");return}
      busy($("boxJoinGo"),async()=>{await call(await keys(c),"GET","info");save(c);ls("codeSaved",c.slice(-9));location.reload()})};
    return}
  /* 설정과 설명서를 노션 없는 버전에 맞게 바꾼다 */
  only("box");K().then(k=>$("helpAddr").append(copyRow("알림 보낼 주소",address(k))));
  /* 단축어를 받고 돌아오면 알림이 왔는지 저절로 확인한다 */
  let got=ls("linkedBox")===code.slice(-9)&&2;const test=async()=>{const i=await call(await K(),"GET","info");$("boxLast").textContent=i.last?(i.bad?"":"✓ 연결됐어요. ")+when(i.last,i.bad):when(0);$("boxLast").classList.toggle("okay",!!i.last&&!i.bad);if(i.last&&!i.bad){got=1;ls("linkedBox",code.slice(-9));window.drawStart?.()}};
  $("boxTest").onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{await test()}catch(x){$("boxLast").textContent=why(x)}b.disabled=false};
  const watch=()=>{if((!got||got===2&&!$("tab-help").hidden)&&!document.hidden)test().catch(()=>{})};document.addEventListener("visibilitychange",watch);
  watch();let left=60;const tm=setInterval(()=>{if(got||left<1)return clearInterval(tm);if(!document.hidden&&!$("tab-help").hidden){left--;watch()}},5000);
  $("boxGet").href=SHORTCUT;K().then(k=>{$("boxGet").onclick=()=>{navigator.clipboard?.writeText(address(k)).catch(()=>{})}});
  $("srcLink").hidden=true;$("shareSec").hidden=true;$("linkT").textContent="내역은 암호화해서 서버에 있고, 푸는 코드는 이 기기에만 있어요. 코드를 잃어버리면 아무도 내역을 되살릴 수 없으니 꼭 따로 적어 두세요.";
  K().then(k=>$("linkBox").append(copyRow("내 코드",code),copyRow("알림 보낼 주소",address(k))));info().then(i=>{$("linkLast").textContent="마지막 알림: "+when(i.last,i.bad)}).catch(()=>{});
  $("logout").onclick=()=>{if(!confirm("이 기기에서 연결을 끊을까요? 내 코드를 적어 두지 않았다면 내역을 다시 볼 수 없어요."))return;window.LEDGER_FORGET("box");location.reload()};
  const w=$("boxWipe");w.hidden=false;w.onclick=async()=>{if(!confirm("서버에 있는 내역과 설정을 모두 지울까요? 되돌릴 수 없어요."))return;try{await call(await K(),"DELETE","all");window.LEDGER_FORGET("box");location.reload()}catch(e){alert(why(e))}}});
})();
