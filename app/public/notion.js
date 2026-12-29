/* 노션 연결. 토큰은 이 기기의 localStorage에만 두고, 같은 주소의 /api 를 거쳐 노션에 요청한다. */
(()=>{
const $=id=>document.getElementById(id),ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{return null}};
const hex=id=>String(id).replace(/-/g,""),text=a=>(a||[]).map(t=>t.plain_text).join(""),rich=s=>{const a=[];for(let i=0;i<s.length;i+=1900)a.push({type:"text",text:{content:s.slice(i,i+1900)}});return a};
const fail=(code,status)=>Object.assign(new Error(code),{code,status}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let token=ls("token")||"";
const dbId=ls("db")||"";
window.LEDGER_DB=dbId;

async function api(method,path,body,tk=token){
  for(let n=0;;n++){
    let r;try{r=await fetch("/api/"+path,{method,headers:{"x-notion-token":tk,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined})}catch{throw fail("network",0)}
    if(r.ok)return r.json();
    if((r.status===429||r.status===409||r.status===529)&&n<3){await sleep(Math.min(10,+r.headers.get("retry-after")||1)*1000);continue}
    throw fail({401:"needs_reauth",403:"tool_error",400:"tool_error",404:"tool_error",429:"rate_limited"}[r.status]||"upstream",r.status)}}

/* 노션 값 <-> 화면에서 쓰는 값 */
const TYPE={"앱":"title","알림 원문":"rich_text","가맹점 수정":"rich_text","메모":"rich_text","금액 수정":"number","분류 수정":"select","종류":"select","합계 제외":"checkbox","날짜 수정":"date","원래 금액":"number","정산 대상":"rich_text","분류 나누기":"rich_text","돈 평가":"select"};
const NEED={"알림 원문":{rich_text:{}},"가맹점 수정":{rich_text:{}},"메모":{rich_text:{}},"금액 수정":{number:{format:"won"}},"분류 수정":{select:{}},"종류":{select:{options:[{name:"지출",color:"red"},{name:"수입",color:"blue"}]}},"합계 제외":{checkbox:{}},"날짜 수정":{date:{}},"원래 금액":{number:{format:"won"}},"정산 대상":{rich_text:{}},"분류 나누기":{rich_text:{}},"돈 평가":{select:{options:[{name:"잘 썼어요",color:"green"},{name:"아까워요",color:"red"}]}}};
const esc=s=>s.replace(/\\/g,"\\\\");
function row(p){
  const r={url:"https://app.notion.com/p/"+hex(p.id),"기록 시각":p.created_time,"작성자":p.created_by?.id||""};
  for(const k in TYPE){const v=p.properties[k];if(!v)continue;const t=v.type;
    if(t==="title"||t==="rich_text")r[k]=esc(text(v[t]));
    else if(t==="number"){if(v.number!==null)r[k]=v.number}
    else if(t==="select"){if(v.select)r[k]=v.select.name}
    else if(t==="checkbox")r[k]=v.checkbox?"__YES__":"__NO__";
    else if(t==="date"&&v.date){r["date:날짜 수정:start"]=v.date.start;r["date:날짜 수정:is_datetime"]=v.date.start.length>10?1:0}}
  return r}
function props(p){
  const o={};
  for(const k in p){const v=p[k];
    if(k==="date:날짜 수정:start"){o["날짜 수정"]={date:v?{start:v}:null};continue}
    if(k.startsWith("date:"))continue;
    const t=TYPE[k];if(!t)continue;
    o[k]=t==="number"?{number:v}:t==="select"?{select:v?{name:v}:null}:t==="checkbox"?{checkbox:v==="__YES__"}:{[t]:v?rich(String(v)):[]}}
  return o}

/* 새 기능에 필요한 칸이 없으면 처음 한 번 표에 추가한다 */
const SCHEMA="3";let columns=null;
const needColumns=()=>ls("schema")===SCHEMA?null:columns??=(async()=>{try{await addColumns(await api("GET","databases/"+dbId),token);ls("schema",SCHEMA)}catch(e){columns=null;throw e}})();
const mcp={async callTool(_,tool,a){
  if(tool==="trash"){await api("PATCH","pages/"+a.page_id,{archived:a.on});return{payload:{}}}
  if(tool!=="notion-query-data-sources")await needColumns();
  if(tool==="notion-query-data-sources"){
    const d=a.data,day=d.filter.filters[0].value.value,q={page_size:100,sorts:[{timestamp:"created_time",direction:"descending"}],filter:{timestamp:"created_time",created_time:{on_or_after:new Date(day+"T00:00").toISOString()}}};
    if(d.start_cursor)q.start_cursor=d.start_cursor;
    const r=await api("POST",`databases/${dbId}/query`,q);
    return{payload:{results:r.results.filter(p=>p.properties).map(row),has_more:r.has_more,next_cursor:r.next_cursor}}}
  if(tool==="notion-update-page"){await api("PATCH","pages/"+a.page_id,{properties:props(a.properties)});return{payload:{}}}
  const r=await api("POST","pages",{parent:{database_id:dbId},properties:props(a.pages[0].properties)});
  return{payload:{pages:[{id:r.id}]}}}};

/* 예산·고정지출 같은 설정: 가계부가 놓인 노션 페이지 안에 '가계부 앱 설정' 페이지로 둔다. 표가 페이지 안에 없으면 표에 같은 이름의 줄(합계 제외)로 둔다. */
const TITLE="가계부 앱 설정";
async function kids(id,pick){let c="";for(let i=0;i<20;i++){const r=await api("GET",`blocks/${id}/children?page_size=100${c&&"&start_cursor="+c}`),x=r.results.find(pick);if(x)return x;if(!r.has_more)return null;c=r.next_cursor}return null}
const gone=e=>e.status===404||e.status===400||e.status===403;
async function spot(){ // 설정을 둘 페이지
  const p=(await api("GET","databases/"+dbId)).parent;return p?.type==="page_id"?p.page_id:null}
const codeOf=async id=>{const c=await kids(id,b=>b.type==="code");return c?{code:c.id,value:text(c.code.rich_text)}:null};
async function findPrefs(){
  let page=null;
  try{page=await spot();const c=page&&await kids(page,b=>b.type==="child_page"&&b.child_page.title===TITLE),v=c&&await codeOf(c.id);if(v)return{page,...v}}catch(e){if(!gone(e))throw e;page=null}
  const q=await api("POST",`databases/${dbId}/query`,{page_size:5,filter:{property:"앱",title:{equals:TITLE}},sorts:[{timestamp:"created_time",direction:"ascending"}]});
  for(const x of q.results){const v=await codeOf(x.id);if(v)return{page,...v}}
  return{page}}
const local=()=>{try{return JSON.parse(ls("prefs")||"null")}catch{return null}};
const doc={
  async get(){
    let v=null,id=ls("prefsBlock");
    if(id)try{const b=await api("GET","blocks/"+id);if(b.archived||b.in_trash)throw fail("",404);v=text(b.code.rich_text)}catch(e){if(!gone(e))throw e;ls("prefsBlock",null);id=null}
    if(!id){const f=await findPrefs();if(f.code){ls("prefsBlock",f.code);v=f.value}}
    let d=null;try{d=v?JSON.parse(v):null}catch{}
    d=d||local();if(d)ls("prefs",JSON.stringify(d));
    return{exists:!!d,data:()=>d,metadata:{}}},
  async set(n){
    const s=JSON.stringify(n);let id=ls("prefsBlock");
    if(id)try{await api("PATCH","blocks/"+id,{code:{rich_text:rich(s)}})}catch(e){if(!gone(e))throw e;ls("prefsBlock",null);id=null}
    if(!id){const f=await findPrefs();
      if(f.code){await api("PATCH","blocks/"+f.code,{code:{rich_text:rich(s)}});ls("prefsBlock",f.code)}
      else{
        const children=[{type:"paragraph",paragraph:{rich_text:rich("웹앱에서 정한 예산, 고정지출 같은 설정이에요. 지우거나 고치지 마세요.")}},{type:"code",code:{language:"json",rich_text:rich(s)}}];
        const add=b=>api("POST","pages",{...b,children}),asRow=()=>add({parent:{database_id:dbId},properties:{"앱":{title:rich(TITLE)},"합계 제외":{checkbox:true}}});
        let p;if(f.page)try{p=await add({parent:{page_id:f.page},properties:{title:{title:rich(TITLE)}}})}catch(e){if(!gone(e))throw e}
        p=p||await asRow();const c=await codeOf(p.id);if(c)ls("prefsBlock",c.code)}}
    ls("prefs",s)}};

const downloads={async save({filename,data}){
  const f=new File([data],filename,{type:"text/csv"});
  if(matchMedia("(pointer:coarse)").matches&&navigator.canShare?.({files:[f]})){await navigator.share({files:[f]});return}
  const a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1e4)}};

window.LEDGER_DOWNLOADS=downloads;
const ready=!!(token&&dbId)&&ls("mode")!=="start"; // start: 노션 연결은 둔 채 시작 화면을 보는 중
window.claude={use:n=>ready?Promise.resolve({mcp,db:{doc:()=>doc},downloads}[n]||null):new Promise(()=>{})};

/* 연결 화면 */
const isLedger=d=>d.object==="database"&&!d.archived&&!d.in_trash&&d.properties?.["알림 원문"]&&Object.values(d.properties).some(p=>p.type==="title"&&p.name==="앱");
async function search(tk){const out=[];let c;for(let i=0;i<5;i++){const r=await api("POST","search",{page_size:100,filter:{property:"object",value:"database"},...(c?{start_cursor:c}:{})},tk);out.push(...r.results.filter(isLedger));if(!r.has_more)break;c=r.next_cursor}return out}
async function fromLink(link,tk){
  const id=(link.split("?")[0].replace(/-(?=[0-9a-f]{4}|[0-9a-f]{12})/g,"-").match(/[0-9a-f]{32}/g)||[]).pop()||hex(link.split("?")[0]).match(/[0-9a-f]{32}/)?.[0];if(!id)return[];
  try{const d=await api("GET","databases/"+id,null,tk);return isLedger(d)?[d]:[]}catch(e){if(!gone(e))throw e}
  try{const old=token;token=tk;let b;try{b=await kids(id,b=>b.type==="child_database")}finally{token=old}if(!b)return[];const d=await api("GET","databases/"+b.id,null,tk);return isLedger(d)?[d]:[]}catch(e){if(gone(e))return[];throw e}}
async function addColumns(d,tk){const miss={};for(const k in NEED)if(!d.properties[k])miss[k]=NEED[k];if(Object.keys(miss).length)await api("PATCH","databases/"+d.id,{properties:miss},tk)}
async function finish(d,tk){
  await addColumns(d,tk);
  for(const k of["prefs","prefsBlock"])ls(k,null);
  ls("mode","notion");ls("startingNotion","1");ls("daySeenNotion",null);ls("schema",SCHEMA);ls("token",tk);ls("db",hex(d.id));
  if(ls("token")!==tk)throw fail("storage");
  const names=$("cName").value.split(",").map(s=>s.trim()).filter(s=>s.length>1);
  if(names.length)ls("firstNames",JSON.stringify(names));
  location.reload()}
const msg=e=>({needs_reauth:"노션이 이 토큰을 받아주지 않았어요. 토큰을 다시 복사해 붙여넣어 주세요.",network:"인터넷에 연결되지 않았어요. 연결을 확인하고 다시 눌러 주세요.",rate_limited:"요청이 많아 잠시 막혔어요. 1분 뒤 다시 눌러 주세요.",storage:"이 브라우저가 저장을 막고 있어요. 개인정보 보호 모드를 끄고 다시 해 주세요.",tool_error:"표를 고칠 권한이 없어요. 노션 연결 설정에서 ‘콘텐츠 업데이트’와 ‘콘텐츠 입력’을 켜 주세요."}[e.code]||"노션에서 응답을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.");
addEventListener("DOMContentLoaded",()=>{
  if(window.LEDGER_BOX)return; // 노션 없이 쓰는 중
  if(ready){$("srcLink").href="https://app.notion.com/p/"+dbId;
    $("logout").onclick=()=>{if(!confirm("이 기기에서 연결을 끊을까요? 노션에 있는 내역은 그대로 남아요."))return;window.LEDGER_FORGET("notion");location.reload()};
    const f=ls("firstNames");
    if(f)(async()=>{try{const s=await doc.get(),n=s.exists?s.data():{};if(!n.names?.length){n.names=JSON.parse(f);await doc.set(n);ls("firstNames",null);location.reload()}else ls("firstNames",null)}catch{}})();
    return}
  document.body.classList.add("off");$("connect").hidden=false;
  if(/iPhone|iPad/.test(navigator.userAgent)&&!navigator.standalone)$("homeTip").hidden=false;
  const err=t=>{$("cErr").textContent=t};
  $("connectForm").addEventListener("submit",async e=>{
    e.preventDefault();const tk=$("cToken").value.trim(),b=$("cGo");$("cPick").hidden=true;
    if(!/^(ntn_|secret_)[A-Za-z0-9]+$/.test(tk)){err("토큰은 ntn_ 으로 시작해요. 노션에서 다시 복사해 주세요.");$("cToken").focus();return}
    err("");b.disabled=true;b.textContent="가계부를 찾고 있어요…";
    try{const link=$("cLink").value.trim(),list=link?await fromLink(link,tk):await search(tk);
      if(!list.length){$("cLinkRow").hidden=false;err(link?"이 링크에서 가계부 표를 찾지 못했어요. 노션 연결에 이 페이지를 추가했는지 확인해 주세요.":"가계부 표를 찾지 못했어요. 가계부 페이지의 링크를 아래에 붙여넣고 다시 눌러 주세요.");$("cLink").focus()}
      else if(list.length===1)return await finish(list[0],tk);
      else{$("cPick").hidden=false;const box=$("cList");box.textContent="";list.forEach(d=>{const x=document.createElement("button");x.type="button";x.textContent=`${text(d.title)||"제목 없는 표"} (${new Date(d.created_time).toLocaleDateString("ko-KR")}에 만듦)`;x.onclick=()=>finish(d,tk).catch(e=>err(msg(e)));box.append(x)})}
    }catch(e){err(msg(e))}
    b.disabled=false;b.textContent="연결하기"})});
})();
