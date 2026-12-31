{
const SRC="collection://"+(window.LEDGER_DB||"");
const HUE={"식비":18,"카페":32,"마트·편의점":140,"교통":212,"쇼핑":330,"구독·통신":268,"주거·공과금":190,"의료":300,"문화":48,"교육":84,"기타":160};
const COLS=["앱","알림 원문","금액 수정","가맹점 수정","분류 수정","합계 제외","메모","기록 시각","날짜 수정","종류"];
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";"),W=n=>`<span class="num">${won(n)}</span>`;
const toNum=s=>+String(s).replace(/[^0-9]/g,"").slice(0,12);
const hue=c=>`--h:${HUE[c]??[...c].reduce((a,k)=>(a*31+k.charCodeAt(0))%360,7)}${c==="기타"?";--s:12%":""}`;
let CATS=BASE;const setCats=()=>{CATS=[...BASE.slice(0,-1),...(prefs.cats||[]).map(c=>c.n),"기타"]};
let mcp=null,db=null,dl=null,prefsOk=false,tab="list",view="list",day="",fcat="",showOff=false,finding=false,qAll=false,editing=null,loading=false,loadedAt=0,sel=null,failed=false,haveFrom=null,fixing="";
let since=new Date(month.getFullYear(),month.getMonth()-6,1);

const asks=()=>rows.filter(x=>x.kind==="묻기"&&Date.now()-x.date<31*864e5&&mine(x));

/* ---------- 잔액 검산 ----------
   앞 알림 잔액에서 이번 금액을 더하거나 뺀 값이 이번 알림 잔액과 다르면, 그 사이에 기록되지 않은 돈이 있다 */
let books=[];
function audit(){
  const g={},done=new Set(prefs.gaps||[]);books=[];
  for(const x of rows){x.hint=0;if(x.bal===null||!x.dir)continue;const no=(x.raw.match(/[0-9*]+-[0-9*]+-[0-9*-]+/)||x.raw.match(/[(][0-9]{4}[)]/)||[""])[0];(g[x.card+"|"+no]??=[]).push(x)}
  const move=x=>(x.dir==="in"||x.cancel?1:-1)*x.parsed,fits=(a,b)=>b.parsed!==null&&a.bal+move(b)===b.bal;
  for(const k in g){
    const l=g[k].sort((a,b)=>a.at-b.at||a.made-b.made),bk={card:l[0].card,no:k.split("|")[1],n:l.length,last:null,gaps:[]};
    /* 거의 같은 때 온 두 알림은 순서가 바뀌어 올 수 있다 */
    for(let i=1;i<l.length-1;i++)if(!fits(l[i-1],l[i])&&l[i+1].at-l[i].at<18e4&&fits(l[i-1],l[i+1])&&fits(l[i+1],l[i]))[l[i],l[i+1]]=[l[i+1],l[i]];
    for(let i=1;i<l.length;i++){
      const a=l[i-1],b=l[i];if(b.parsed===null){if(a.bal>b.bal)b.hint=a.bal-b.bal;continue}
      const miss=a.bal+move(b)-b.bal;if(!miss||done.has(a.id+b.id)||Date.now()-b.at>62*864e5)continue;
      const v=Math.abs(miss),near=rows.filter(y=>y.bal===null&&y.amount&&y.date>=a.at-6e5&&y.date<=+b.at+6e5);
      if(near.some(y=>(y.total??y.parsed??y.amount)===v))continue;
      const rest=v-near.filter(y=>!y.raw&&y.state==="ok"&&(y.type==="수입")===(miss<0)).reduce((s,y)=>s+(y.total??y.amount),0);
      if(rest>0)bk.gaps.push({id:a.id+b.id,v:rest,out:miss>0,a,b,card:b.card})}
    bk.last=l[l.length-1];books.push(bk)}}
const gapsAll=()=>who?[]:books.flatMap(b=>b.gaps);
const tm=d=>`${d.getMonth()+1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
function drawBooks(){
  const has=new Set(books.map(b=>b.card)),no=[...new Set(rows.filter(x=>x.raw&&(x.dir==="pay"||x.dir==="out")&&!has.has(x.card)).map(x=>x.card))];
  $("books").innerHTML=(books.length?books.map(b=>`<div class="item"><span class="t"><b>${esc(b.card)}</b><small>${b.no?esc(b.no)+" · ":""}${tm(b.last.at)} 기준</small><small class="${b.gaps.length?"bad":""}">${b.n<2?"알림이 하나 더 오면 검산을 시작해요":b.gaps.length?`기록 안 된 돈 ${b.gaps.length}곳. 내역 화면에서 확인하세요`:`✓ 알림 ${b.n}건의 잔액이 맞아요`}</small></span><span class="num">${won(b.last.bal)}</span></div>`).join(""):'<p class="mute" style="line-height:1.65">잔액이 적힌 입출금 알림이 오면 여기서 빠진 돈이 없는지 자동으로 계산해요.</p>')
  +(no.length?`<p class="mute" style="margin-top:14px;line-height:1.65">${esc(no.join(", "))} 알림에는 잔액이 없어서, 아래에 카드 앱 금액을 적어 맞춰 보세요.</p>`:"")}
/* ---------- 노션 ---------- */
const unwrap=r=>{let p=r?.payload??r?.structuredContent;if(p==null)p=r?.content?.find(c=>c.type==="text")?.text;return typeof p==="string"?JSON.parse(p):p};
const ASK="노션 사용을 허용해야 내역을 볼 수 있어요. 새로 고침을 눌러 다시 허용해 주세요.",LINK="이 계정에 노션이 연결돼 있지 않아요. 설정에서 연결을 끊고 다시 연결해 주세요.";
const BOX=!!window.LEDGER_BOX,SRV=BOX?"서버":"노션",BIN=BOX?"지운 직후에만 ‘되돌리기’로 살릴 수 있어요.":"노션 휴지통으로 옮겨져서 30일 안에는 되살릴 수 있어요.";
const BOXERR={needs_reauth:"이 코드로 만든 가계부를 찾지 못했어요. 설정에서 연결을 끊고 코드를 다시 넣어 주세요.",tool_error:"서버가 요청을 거절했어요. 다시 불러온 뒤 해 보세요.",full:"저장 공간이 가득 찼어요."};
const why=e=>(BOX&&BOXERR[e?.code])||({needs_reauth:"노션 토큰이 바뀌었거나 지워졌어요. 설정에서 연결을 끊고 새 토큰으로 다시 연결해 주세요.",server_not_connected:LINK,server_not_found:LINK,approval_required:ASK,consent_required:ASK,not_granted:ASK,rate_limited:"요청이 많아 잠시 막혔어요. 1분 뒤 다시 불러와 주세요.",tool_error:"노션이 요청을 거절했어요. 가계부 표가 그대로 있는지 확인해 주세요."}[e?.code]||SRV+"에서 응답을 받지 못했어요. 인터넷을 확인하고 다시 불러와 주세요.");
const say=(t,retry)=>{$("statusT").textContent=t;$("retry").hidden=!retry;$("status").hidden=!t};
let fromCache=false,toastT;function toast(t,undo,label="되돌리기"){const el=$("toast"),b=el.lastElementChild;el.firstElementChild.textContent=t;b.hidden=!undo;b.textContent=label;b.onclick=()=>{el.hidden=true;undo()};el.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>el.hidden=true,undo?7000:3000)}
/* 기록 시각이 from 뒤인 내역을 모두 받는다. first는 첫 쪽을 받았을 때 부른다 */
async function fetchRows(from,first){
  const got=[];let cursor;
  for(let i=0;i<400;i++){
    const data={mode:"rows",data_source_url:SRC,limit:100,filter_properties:COLS,filter:{type:"group",operator:"and",filters:[{type:"property",property:"기록 시각",propertyType:"created_time",operator:"date_is_on_or_after",value:{type:"exact",value:dk(from)}}]},sort:[{property:"기록 시각",direction:"descending"}]};
    if(cursor)data.start_cursor=cursor;
    const p=unwrap(await mcp.callTool("Notion","notion-query-data-sources",{data}));
    got.push(...p.results);cursor=p.next_cursor;if(!i)first?.(got);
    if(!p.has_more||!cursor)break}
  return got}
async function load(){
  if(!mcp||loading)return;loading=true;const from=since;$("reload").disabled=true;if(!rows.length)say(SRV+"에서 내역을 불러오고 있어요…");
  try{const got=await fetchRows(from,g=>{if(!loadedAt&&!fromCache){raws=g.slice();rebuild();say("");draw()}});
    raws=got;rebuild();loadedAt=Date.now();haveFrom=from;failed=false;say("");keepRows()
  }catch(e){failed=true;say(why(e)+(rows.length?" 지금은 전에 불러온 내역을 보여주고 있어요.":""),true)}
  loading=false;$("reload").disabled=false;draw();if(since<from&&!failed)load()}
/* 끊겼던 인터넷이 돌아오면 저절로 다시 불러온다 */
function retry(){if(failed&&navigator.onLine&&!$("dlg").open&&!sel)load()}
addEventListener("online",retry);$("dlg").addEventListener("close",retry);
const whySave=e=>why(e).replace("다시 불러와","다시 저장해");
const write=(id,properties)=>mcp.callTool("Notion","notion-update-page",{page_id:id,command:"update_properties",allow_async:false,properties});
/* 저장이 끝나면 다시 불러오지 않고 화면만 고친다. 되돌리기용 이전 값도 함께 만든다 */
async function change(id,p){
  await write(id,p);const r=raws.find(r=>r.url.includes(id));if(!r)return null;const old={};
  for(const k in p){if(k.endsWith(":is_datetime"))continue;old[k]=r[k]??(k==="합계 제외"?"__NO__":null)}
  if(old["date:날짜 수정:start"])old["date:날짜 수정:is_datetime"]=r["date:날짜 수정:is_datetime"]??1;
  for(const k in p)p[k]===null?delete r[k]:r[k]=p[k];
  rebuild();keepRows();draw();return async quiet=>{try{await change(id,old);if(quiet!==true)toast("되돌렸어요")}catch(e){toast(why(e))}}}
async function trash(x){await mcp.callTool("Notion","trash",{page_id:x.id,on:true});const r=x.r;raws=raws.filter(y=>y!==r);rebuild();keepRows();draw();return async quiet=>{try{await mcp.callTool("Notion","trash",{page_id:x.id,on:false});raws.push(r);rebuild();keepRows();draw();if(quiet!==true)toast("되돌렸어요")}catch(e){toast(why(e))}}}
/* 여러 건을 차례로 고친다. 중간에 멈추면 거기까지만 고치고 알린다 */
async function bulk(ids,fn,done){
  const L=[];for(const b of $("bulk").querySelectorAll("button"))b.disabled=true;let err=null;
  for(const id of ids){$("bulkT").textContent=`${L.length+1}/${ids.length} 저장하고 있어요…`;const x=rows.find(y=>y.id===id);if(!x)continue;try{const u=await fn(x);if(u)L.push(u)}catch(e){err=e;break}}
  for(const b of $("bulk").querySelectorAll("button"))b.disabled=false;sel=null;draw();
  toast(err?`${L.length}건만 고쳤어요. ${why(err)}`:`${L.length}건을 ${done}`,L.length?async()=>{for(const u of L.reverse())await u(true);toast("되돌렸어요")}:undefined)}

const CK="rows:"+SRC.slice(-12);
function keepRows(){keep(CK,JSON.stringify(raws.slice(0,500)))}
function cached(){try{const c=JSON.parse(keep(CK)||"null");if(Array.isArray(c)&&c.length){raws=c;rebuild();return true}}catch{}return false}

/* ---------- 처음 할 일 ---------- */
const MODE=BOX?"Box":"Notion";
const PUSHABLE=BOX&&"PushManager"in window&&"serviceWorker"in navigator&&(navigator.standalone||!/iPhone|iPad/.test(navigator.userAgent));
/* 코드 저장은 안 하면 내역을 영영 잃을 수 있어서 끝낼 때까지 남긴다. 푸시 안내는 한 번 닫으면 다시 안 나온다 */
function todos(){
  if(!prefsOk||!loadedAt)return{L:[]};const first=keep("starting"+MODE)==="1",on=(keep("push")||"").split(",");
  const code={t:"내 코드 저장하기",g:"set",at:"linkBox",ok:!BOX||keep("codeSaved")===SRC.slice(-9)},link={t:"결제 알림 연결하기",g:"help",ok:raws.some(r=>r["알림 원문"])||BOX&&keep("linkedBox")===SRC.slice(-9)};
  const push=!PUSHABLE||keep("pushAsk")==="0"?null:!on[0]?{t:"푸시 알림 켜기",g:"set",at:"pushBox"}:!on.includes("judge")?{t:"저녁 9시 알림 켜기",g:"set",at:"pushBox"}:first?{t:"푸시 알림 켜기",g:"set",at:"pushBox",ok:true}:null;
  const L=(first?[BOX&&code,link,push]:[!code.ok&&code,push]).filter(Boolean);return{L:L.some(x=>!x.ok)?L:[],first,must:!code.ok||first&&!link.ok}}
/* 큰 카드는 한 번에 하나만 보여준다. 꼭 할 일, 돌아보기, 푸시 안내 순서이고, 저녁 알림을 눌러 들어오면 돌아보기가 먼저다 */
let judgeFirst=false;
function drawStart(){
  const{L,first,must}=todos(),j=!!$("judge").querySelector("[data-jid]"),on=L.length&&!(j&&(judgeFirst||!must));if(on)$("judge").innerHTML="";if(!j&&loadedAt&&prefsOk&&!loading)judgeFirst=false;
  $("start").innerHTML=on?`<div class="jcard"><div class="row sp"><b>${first?"처음 할 일":"할 일"}</b>${L.some(x=>!x.ok&&x.at!=="linkBox")?'<button class="bare" data-startx="1">그만 보기</button>':""}</div>${L.map(({t,g,at,ok},i)=>`<button class="todo" data-tab="${g}"${at?` data-at="${at}"`:""}><span class="ck" aria-hidden="true">${ok?"✓":i+1}</span><span class="grow">${t}</span><small>${ok?"했어요":"하러 가기"}</small></button>`).join("")}</div>`:""}
document.addEventListener("click",e=>{if(e.target.closest("[data-startx]")){keep("starting"+MODE,"0");keep("pushAsk","0");draw()}},true);

/* ---------- 설정 저장 ---------- */
let saving=Promise.resolve();
function savePrefs(fn){
  if(!db||!prefsOk){toast("설정을 저장할 수 없어요. 새로 고침한 뒤 다시 해 주세요.");return Promise.resolve(false)}
  return saving=saving.then(async()=>{
    // 다른 기기에서 바꾼 설정을 지우지 않게, 최신 설정을 받아 이번에 바꾼 것만 더한다
    for(let i=0;;i++)try{const d=db.doc("prefs/main"),s=await d.get(),n=structuredClone(s.exists?s.data():prefs);fn(n);await d.set(n);prefs=n;draw();return true}catch(e){if(e?.status===409&&i<3)continue;toast("설정을 저장하지 못했어요.");return false}})}
const COLORS={green:["연한 초록","#a9dec6","#10352a","#1f4a3a","#e8f3ed"],deep:["진한 초록","#0b6b50","#fff"],blue:["파랑","#1f4fd8","#fff"],coral:["코랄","#c93c28","#fff"],purple:["보라","#5b3cc4","#fff"],gray:["먹색","#3a3a3e","#fff"],yellow:["노랑","#ffe600","#111","#4a4300","#fff6b0"]};
const keep=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch{return null}};
function paint(k){const c=COLORS[k]||COLORS.green,st=document.documentElement.style;st.setProperty("--key",c[1]);st.setProperty("--on",c[2]);st.setProperty("--hk",`light-dark(${c[1]},${c[3]||c[1]})`);st.setProperty("--ho",`light-dark(${c[2]},${c[4]||c[2]})`);st.setProperty("--cal",c[3]?1:.4)}
let color=keep("color")||"green";paint(color);
function setColor(k){color=k;paint(k);drawColors();keep("color",k)}
function drawColors(){$("colors").innerHTML=Object.entries(COLORS).map(([k,c])=>`<button data-color="${k}" aria-pressed="${k===color}"><i style="background:${c[1]}"></i>${c[0]}</button>`).join("")}
function hideAmt(v){document.body.classList.toggle("hide-amt",v);$("eye").setAttribute("aria-pressed",v);$("eye").setAttribute("aria-label",v?"금액 보이기":"금액 가리기");keep("hide",v?"1":"")}

const TABS={list:"내역",stats:"통계",budget:"예산",fixed:"고정지출",cards:"카드",rules:"분류 관리",help:"사용 설명서",set:"설정"};
/* ---------- 화면 ---------- */
function fixedState(){
  const now=new Date(),cur=isNow(),list=inMonth(month).filter(x=>x.state==="ok"&&x.net>0);
  return(prefs.fixed||[]).map(f=>{const hit=list.find(x=>norm(x.name).includes(norm(f.name))),m=f.day<SD()?shift(month,1):month,at=new Date(m.getFullYear(),m.getMonth(),Math.min(f.day,new Date(m.getFullYear(),m.getMonth()+1,0).getDate())),i=nth(at);return{...f,hit,at,i,d:at.getDate(),late:cur&&!hit&&i<nth(now)}}).sort((a,b)=>a.i-b.i)}
const bar=(v,max,over,st="",mark=0)=>`<div class="track${mark?" mk":""}">${mark?`<u style="left:${mark/max*100}%"></u>`:""}<i class="${over?"over":""} ${st&&!over?"dot":""}" style="${st};width:${max>0?Math.max(0,Math.min(100,v/max*100)):0}%"></i></div>`;
function drawHero(){
  const now=new Date(),cur=isNow(),all=inMonth(month),spent=sum(all),inc=sum(inMonth(month,"수입")),B=who?0:+(prefs.budget||0);
  const before=inMonth(shift(month,-1)).filter(x=>!cur||nth(x.date)<=nth(now)),diff=spent-sum(before);
  $("hero").classList.toggle("small",tab!=="list");const flat=["budget","rules","help","set"].includes(tab);$("hero").classList.toggle("plain",flat);$("monthNav").hidden=$("eye").hidden=flat;$("pageT").textContent=TABS[tab];
  $("monthBtn").innerHTML=(month.getFullYear()===now.getFullYear()?"":month.getFullYear()+"년 <wbr>")+(month.getMonth()+1)+"월";if(SD()>1){const a=pStart(month),b=new Date(pStart(shift(month,1))-864e5);$("monthBtn").innerHTML=`${a.getMonth()+1}.${a.getDate()}<wbr>~${b.getMonth()+1}.${b.getDate()}`}$("next").disabled=cur;
  const unknown=!loadedAt&&!rows.length;$("total").textContent=unknown?"–":won(spent);$("totalL").hidden=flat||tab==="list";$("totalL").textContent=SD()>1?"이 기간에 쓴 돈":cur?"이번 달 쓴 돈":`${month.getMonth()+1}월에 쓴 돈`;
  $("compare").innerHTML=!before.length?"":diff===0?"지난달과 같아요":`지난달${cur?" 이맘때":""}보다 <b>${W(Math.abs(diff))} ${diff>0?"더":"덜"}</b> 썼어요`;
  const h=$("heroBar");h.hidden=!B||unknown;if(B)h.firstChild.style.width=Math.max(0,Math.min(100,spent/B*100))+"%";
  const f=[];
  if(B&&!unknown){f.push([spent>B?"예산을 넘었어요":`예산 ${Math.max(0,Math.round(spent/B*100))}% 사용, 남은 돈`,won(Math.abs(B-spent))]);
    if(cur&&spent<B){const left=days(month)-nth(now)+1,due=fixedState().filter(x=>!x.hit).reduce((s,x)=>s+x.amount,0);const over=due+spent-B;f.push(["하루에 쓸 수 있는 돈",won(Math.max(0,Math.floor(-over/left/100)*100)),over>0?`나갈 고정지출이 ${won(over)} 더 많아요`:""])}}
  if(inc)f.push(["수입에서 남은 돈",won(inc-spent)]);
  $("facts").innerHTML=f.slice(0,2).map(([a,b,c])=>`<div><span>${a}</span><b class="num">${b}</b>${c?`<small class="num">${c}</small>`:""}</div>`).join("")}
const ic=c=>`<span class="ic" style="${c==="수입"?"--h:222":hue(c)}" aria-hidden="true">${c==="교육"?"학":esc([...c][0])}</span>`;
function row(x){
  const c=catOf(x),sub=[x.state==="check"?"금액을 적어 주세요":x.xfer?(x.xfer==="카드값"?"카드값":x.xfer==="충전"?"충전":"내 계좌 이체"):x.off?"합계에서 뺌":x.forId?"정산에 묶은 입금":x.kind==="정산"?"돌려받은 돈":x.kind==="묻기"?"들어온 돈":x.state==="off"?"결제 아님":x.split&&x.type==="지출"?x.split.map(p=>p.c).join("+"):c,x.card];if(people().length>1&&!who&&person(x))sub.push(person(x));if(x.total&&x.total!==x.amount)sub.push(`총 ${won(x.total)} 중 내 몫`);if(x.cancel&&x.state==="ok")sub.push("취소");if(x.judge&&x.state==="ok")sub.push(x.judge);if(x.memo)sub.push(x.memo);
  const amt=x.amount===null?(x.foreign||"금액 없음"):(x.type==="수입"?"+":x.cancel?"−":"")+won(x.amount);
  return`<button class="item ${x.state==="off"?"off":""}" data-id="${esc(x.id)}" ${sel?`aria-pressed="${sel.has(x.id)}"`:""}>${sel?'<i class="ck"></i>':""}${ic(c)}<span class="t"><b>${esc(x.name)}</b><small>${esc(sub.join(" · "))}</small></span><span class="num ${x.type==="수입"||x.cancel?"in":x.state==="check"?"bad":""}">${esc(amt)}</span></button>`}
/* ---------- 잘 쓴 돈, 아까운 돈 ---------- */
const skipped=()=>{try{return new Set(JSON.parse(keep("skip")||"[]"))}catch{return new Set()}};
const midnight=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()),monday=d=>{const m=midnight(d);m.setDate(m.getDate()-(m.getDay()+6)%7);return m},plus=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const between=(a,b)=>rows.filter(x=>canJudge(x)&&x.date>=a&&x.date<b),regret=l=>l.filter(x=>x.judge===BAD);
const waiting=()=>{const s=skipped();return between(plus(midnight(new Date()),-6),plus(midnight(new Date()),1)).filter(x=>!judged(x)&&!s.has(x.id))};
function weekLine(from,label){
  const l=between(from,plus(from,7)),b=regret(l),t=sum(b);if(!l.some(judged))return"";if(!t)return`<b>${label}에는 아까운 돈이 없었어요</b>`;
  const top=Object.entries(byCat(b)).sort((x,y)=>y[1]-x[1])[0];return`<b>${label} 아까운 돈 ${W(t)}</b>${b.length>1?`<br>${top[1]<t?`그중 ${esc(top[0])} ${W(top[1])}`:`모두 ${esc(top[0])}에 썼어요`}`:`<br>${esc(b[0].name)}`}`}
function drawJudge(){
  const el=$("judge"),l=isNow()&&!sel&&prefsOk?waiting():[],x=l[0],now=new Date(),d=now.getDay();
  const line=!isNow()||sel?"":d===0?weekLine(monday(now),"이번 주"):d===1?weekLine(plus(monday(now),-7),"지난주"):"";
  el.innerHTML=(x?`<div class="jcard" data-jid="${esc(x.id)}"><div class="row" style="gap:14px">${ic(catOf(x))}<span class="t grow"><b>${esc(x.name)}</b><small>${dk(x.date)===dk(now)?"오늘":`${x.date.getMonth()+1}월 ${x.date.getDate()}일`}${l.length>1?` · ${l.length}건 남음`:""}</small></span><b class="num">${won(x.net)}</b></div><div class="jbtn"><button data-judge="${BAD}">${BAD}</button><button data-judge="${GOOD}">${GOOD}</button><button data-judge="" class="bare">넘기기</button></div>${l.length>2?`<button class="bare jall" data-jall="1">${l.length}건 모두 ${GOOD}</button>`:""}</div>`:"")+(line?`<button class="note jweek" data-tab="stats">${line}</button>`:"")}
let judging=Promise.resolve();
function judge(id,v,quiet){
  const r=raws.find(r=>r.url.includes(id));if(!r)return;const old=r["돈 평가"]||null;
  const put=k=>{k?r["돈 평가"]=k:delete r["돈 평가"];rebuild();keepRows();draw()};put(v);
  judging=judging.then(()=>write(id,{"돈 평가":v})).catch(e=>{put(old);toast("고른 것을 저장하지 못했어요. "+why(e).replace("다시 불러와","다시 골라"))});
  if(quiet)return;const left=waiting().length;toast(left?`‘${v}’로 골랐어요`:"최근 결제를 다 골랐어요",()=>{judge(id,old,true)})}
function judgeAll(){
  const L=waiting().map(x=>[x.id,x.r["돈 평가"]||null]);for(const[id]of L)judge(id,GOOD,true);
  toast(`${L.length}건을 ‘${GOOD}’로 골랐어요`,()=>{for(const[id,old]of L)judge(id,old,true)})}
function skips(a){keep("skip",JSON.stringify(a));if(keep("push"))Seal.saved.skip(a).catch(()=>{});draw()}
function skipOne(id){skips([...skipped(),id].slice(-300));toast("넘겼어요",()=>skips([...skipped()].filter(i=>i!==id)))}
function drawRegret(){
  const now=new Date(),m=inMonth(month).filter(canJudge),b=regret(m),t=sum(b),p=sum(regret(inMonth(shift(month,-1)).filter(canJudge))),two=between(plus(midnight(now),-13),plus(midnight(now),1)),n=two.filter(judged).length,any=rows.some(judged);
  $("regret").innerHTML=!any?'<p class="mute" style="line-height:1.65">내역 화면 맨 위에서 결제마다 ‘잘 썼어요’나 ‘아까워요’를 고르면, 줄이고 싶은 돈이 여기에 모여요.</p>':
  `<p><span class="big2 num">${won(t)}</span></p><p class="mute" style="margin-top:6px">${sum(m)?`쓴 돈의 ${Math.round(t/sum(m)*100)}%`:""}${p?`${sum(m)?" · ":""}지난달 전체는 ${W(p)}`:""}</p>`
  +(b.length?`<div style="margin-top:14px">${Object.entries(byCat(b)).sort((x,y)=>y[1]-x[1]).slice(0,5).map(([c,v])=>`<div class="item">${ic(c)}<span class="t"><span class="row sp"><b>${esc(c)}</b><b class="num">${won(v)}</b></span>${bar(v,t,false,hue(c))}</span></div>`).join("")}</div>`:"")
  +(isNow()?`${weekLine(monday(now),"이번 주")?`<div class="note">${weekLine(monday(now),"이번 주")}</div>`:""}<p class="mute" style="margin-top:16px">최근 2주 결제 ${two.length}건 중 ${n}건을 골랐어요.</p>`:"")}
/* 평소 자주 쌓이던 기록이 3일 넘게 끊겼는지 */
function silent(){
  if(!loadedAt||!isNow())return 0;const a=rows.filter(x=>x.raw).map(x=>+x.made).sort((x,y)=>y-x),d=Math.floor((Date.now()-a[0])/864e5);
  return a.filter(t=>a[0]-t<14*864e5).length>=8&&d>=3&&keep("quiet")!==String(a[0])?d:0}
function dupes(){
  const a=rows.filter(x=>x.state==="ok"&&x.type==="지출"&&!x.cancel&&x.raw&&inP(x.date)),ok=new Set(prefs.notDup||[]),out=[],used=new Set();
  a.forEach((x,i)=>{if(used.has(x))return;for(const y of a.slice(i+1))if(!used.has(y)&&x.amount===y.amount&&(x.card!==y.card||x.raw===y.raw)&&Math.abs(x.made-y.made)<3e5&&!ok.has(x.id+y.id)&&!ok.has(y.id+x.id)){used.add(y);out.push([x,y]);break}});return out}
/* 분류를 모르는 가게. 하나씩 묻고, 고르면 규칙으로 기억해 지난 내역과 앞으로의 내역에 함께 쓴다 */
function unknown(){
  if(!isNow()||!prefsOk)return[];const o={};
  for(const x of rows)if(x.state==="ok"&&x.type==="지출"&&!x.cancel&&x.dir!=="out"&&!x.fixedCat&&!x.split&&x.name!=="가맹점 미확인"&&Date.now()-x.date<31*864e5&&mine(x)&&!(prefs.rules||{})[norm(x.name)]&&guess(x.name)==="기타"){const g=o[norm(x.name)]??={name:x.name,c:0,v:0};g.c++;g.v+=x.net}
  return Object.values(o).sort((a,b)=>b.c-a.c||b.v-a.v)}
function drawAlerts(){
  const now=isNow(),here=x=>now||inP(x.date),chk=rows.filter(x=>x.state==="check"&&here(x)),dup=dupes(),t=nth(new Date()),soon=isNow()?fixedState().filter(f=>!f.hit&&f.i>=t&&f.i<=t+7):[],gap=silent(),ask=asks().filter(here),lost=gapsAll().filter(g=>now||inP(new Date(g.b.at))),unk=unknown();
  const n=chk.length+dup.length+(gap?1:0)+ask.length+lost.length,due=soon.reduce((s,f)=>s+f.amount,0),open=$("alerts").querySelector("details")?.open;
  if(!n&&!soon.length&&!unk.length){$("alerts").innerHTML="";return}
  $("alerts").innerHTML=`<details class="note" ${open?"open":""}><summary>${n?"<i></i>":""}<span>${[n?`<b>확인할 내역 ${n}건</b>`:"",due?`곧 나갈 돈 ${W(due)}`:"",unk.length?`분류 정할 가게 ${unk.length}곳`:""].filter(Boolean).join(" · ")}</span><svg class="i"><path d="M7 4l6 5-6 5"/></svg></summary>`
  +lost.slice(0,2).map(g=>`<div class="sub"><b>${g.out?`통장에서 ${W(g.v)}이 더 나갔어요`:`통장에 ${W(g.v)}이 더 들어왔어요`}</b><p>${tm(g.a.at)}부터 ${tm(g.b.at)} 사이예요. ${esc(g.card)} 잔액으로 계산했고, 기록에는 없어요.</p><div class="dupb"><button data-gap="${esc(g.id)}">${g.out?"어디에 썼는지 적기":"어떤 돈인지 적기"}</button><button data-nogap="${esc(g.id)}">안 적을래요</button></div></div>`).join("")
  +ask.slice(0,2).map(x=>`<div class="sub"><b>${W(x.amount)}이 들어왔어요</b><p>${esc(x.name==="가맹점 미확인"?x.card:x.name+", "+x.card)} · ${x.date.getMonth()+1}월 ${x.date.getDate()}일<br>어떤 돈인가요? 다음부터 같은 이름은 저절로 나눠요.</p><div class="dupb" data-ask="${esc(x.id)}"><button data-inc="수입">수입</button><button data-inc="정산">돌려받은 돈</button><button data-inc="제외">합계에 안 넣기</button></div></div>`).join("")
  +(gap?`<div class="sub"><b>${gap}일째 자동 기록이 없어요</b><p>그동안 카드를 썼다면 빠진 거예요. 아이폰 단축어 앱의 자동화가 켜져 있는지 보고, 카드 화면에서 카드 앱 금액과 맞춰 보세요.</p><div class="dupb"><button data-tab="cards">카드 금액 맞춰 보기</button><button data-quiet="1">안 썼어요</button></div></div>`:"")
  +(chk.length?`<div class="sub"><b>금액을 못 읽은 결제</b>${chk.slice(0,3).map(row).join("")}${chk.length>3?`<p class="mute">고치면 다음 ${chk.length-3}건이 나와요.</p>`:""}</div>`:"")
  +dup.slice(0,2).map(([x,y])=>`<div class="sub"><b>같은 결제가 두 번 온 것 같아요</b><p>${W(x.amount)} · ${esc(x.name)}(${esc(x.card)}), ${esc(y.name)}(${esc(y.card)})</p><div class="dupb">${x.card===y.card?`<button data-dup="${esc(y.id)}">하나만 남기기</button>`:`<button data-dup="${esc(y.id)}">${esc(x.card)}만 남기기</button><button data-dup="${esc(x.id)}">${esc(y.card)}만 남기기</button>`}<button data-both="${esc(x.id+y.id)}">둘 다 맞아요</button></div></div>`).join("")
  +unk.slice(0,1).map(g=>`<div class="sub"><b>${esc(g.name)}</b><p>최근 ${g.c}번, ${W(g.v)} 썼어요. 어떤 분류인가요? 고르면 이 가게는 앞으로도 저절로 나눠요.</p><div class="pick" data-uname="${esc(g.name)}">${CATS.map(c=>`<button data-ucat="${esc(c)}">${c==="기타"?"기타로 두기":esc(c)}</button>`).join("")}</div></div>`).join("")
  +(soon.length?`<div class="sub"><b>일주일 안에 나갈 돈</b>${soon.map(f=>`<p class="row sp"><span>${esc(f.name)} · ${f.i===t?"오늘":f.i-t+"일 뒤"}</span>${W(f.amount)}</p>`).join("")}</div>`:"")+"</details>"}
function drawCal(items){
  const by={};for(const x of items)if(x.type==="지출")by[dk(x.date)]=(by[dk(x.date)]||0)+x.net;
  const n=days(month),today=dk(new Date()),vals=Object.values(by).filter(v=>v>0).sort((a,b)=>a-b),top=vals[Math.floor(vals.length*.9)]||1;
  const short=v=>!v?"":Math.abs(v)>=1e4?(v/1e4).toFixed(Math.abs(v)<1e5?1:0).replace(".0","")+"만":v.toLocaleString();
  $("cal").innerHTML=[..."일월화수목금토"].map(d=>`<span class="mute">${d}</span>`).join("")+"<span></span>".repeat(pStart(month).getDay())+Array.from({length:n},(_,i)=>{const a=pStart(month);a.setDate(a.getDate()+i);const k=dk(a),v=by[k]||0;return`<button data-day="${k}" style="--v:${v>0?Math.min(100,15+85*v/top):0}" class="${k===today?"today":""}" ${k>today?"disabled":""} aria-pressed="${k===day}" aria-label="${a.getMonth()+1}월 ${a.getDate()}일 ${won(v)}"><b style="font-weight:500">${SD()>1&&(a.getDate()===1||!i)?a.getMonth()+1+"/":""}${a.getDate()}</b><small class="num">${short(v)}</small></button>`}).join("")}
function drawList(){
  const items=rows.filter(x=>inP(x.date)&&mine(x));drawWho();drawJudge();drawStart();drawAlerts();if(finding||$("q").value||!isNow())$("judge").innerHTML=$("start").innerHTML="";if(finding||$("q").value)$("alerts").innerHTML="";drawCal(items);
  $("segList").setAttribute("aria-pressed",view==="list");$("segCal").setAttribute("aria-pressed",view==="cal");$("calBox").hidden=view!=="cal";$("q").hidden=!finding&&!$("q").value&&innerWidth<860;$("find").setAttribute("aria-expanded",!$("q").hidden);
  const tot={};for(const x of items)if(x.state==="ok")for(const p of parts(x))tot[p.c]=(tot[p.c]||0)+Math.abs(p.v);if(fcat&&!tot[fcat])fcat="";
  const list=Object.keys(tot).sort((a,b)=>(a==="수입")-(b==="수입")||tot[b]-tot[a]);
  $("chips").hidden=$("q").hidden&&!fcat&&!day;$("chips").innerHTML=(day?`<button data-day="${day}" aria-pressed="true">${+day.slice(8)}일만 ✕</button>`:"")+(list.length>1?["",...list].map(c=>`<button data-fcat="${esc(c)}" aria-pressed="${c===fcat}">${esc(c)||"전체"}</button>`).join(""):"");
  const q=norm($("q").value),num=/^[\d,]+원?$/.test(q)?q.replace(/\D/g,""):"",has=x=>norm(x.name+x.memo+x.card).includes(q)||num&&[x.amount,x.net,x.total].some(v=>v&&String(Math.abs(v)).startsWith(num));if(!q)qAll=false;
  const far=q&&!qAll?rows.filter(x=>!inP(x.date)&&mine(x)&&x.state!=="off"&&has(x)).length:0;
  const hit=(qAll?rows.filter(mine):items).filter(x=>(!day||dk(x.date)===day)&&(!q||has(x))&&(!fcat||(x.state!=="off"&&parts(x).some(p=>p.c===fcat)))),off=hit.filter(x=>x.state==="off"),show=showOff?hit:hit.filter(x=>x.state!=="off");
  let last="",h=(q||fcat)&&show.length?`<p class="mute" style="margin-top:18px">${show.length}건, 합계 ${W(Math.abs(fcat?byCat(show)[fcat]||0:sum(show.filter(x=>x.type==="지출"))))}</p>`:"";
  for(const x of show){const k=dk(x.date);if(k!==last){last=k;const t=dk(new Date()),y=new Date();y.setDate(y.getDate()-1);h+=`<div class="day"><span>${k===t?"오늘":k===dk(y)?"어제":`${qAll?x.date.getMonth()+1+"월 ":""}${x.date.getDate()}일 ${"일월화수목금토"[x.date.getDay()]}요일`}</span>${W(sum(show.filter(z=>dk(z.date)===k&&z.type==="지출")))}</div>`}h+=row(x)}
  const wait=haveFrom&&pStart(month)<haveFrom;if(!show.length)h=!loadedAt&&!rows.length?"":wait?`<div class="none"><b>${loading?"내역을 불러오고 있어요…":"이 달 내역을 불러오지 못했어요"}</b></div>`:`<div class="none"><b>${q||fcat||day?"맞는 내역이 없어요":"이 달에는 내역이 없어요"}</b><p class="mute">${q||fcat||day?"검색어나 고른 조건을 바꿔 보세요.":isNow()?"카드 알림이 오면 여기에 저절로 쌓여요. 현금은 맨 위 + 버튼으로 적어요.":""}</p></div>`;
  if(qAll||far)h=`<button data-qall="1" style="margin-top:16px">${qAll?"이 달만 보기":`다른 달에서 ${far}건 더 보기`}</button>`+h;
  if(off.length)h=`<button data-off="1" class="bare offBtn">${showOff?"합계에서 뺀 내역 숨기기":`합계에서 뺀 내역 ${off.length}건 보기`}</button>`+h;
  $("items").innerHTML=h;drawBulk()}
function drawPace(){
  const s=$("pace"),w=s.clientWidth,H=170;if(!w)return;const now=new Date(),n=days(month),end=isNow()?nth(now):n;
  const cum=(m,to)=>{const a=Array(to+1).fill(0);for(const x of inMonth(m)){const d=nth(x.date);if(d<=to)a[d]+=x.net}for(let i=1;i<=to;i++)a[i]+=a[i-1];return a};
  const pr=shift(month,-1),A=cum(month,end),P=cum(pr,days(pr)),B=who?0:+(prefs.budget||0),max=Math.max(1,...A,...P,B)*1.08,X=d=>d/31*(w-8)+2,Y=v=>H-24-Math.max(0,v)/max*(H-40),L=a=>a.map((v,i)=>(i?"L":"M")+X(i).toFixed(1)+" "+Y(v).toFixed(1)).join("");
  s.setAttribute("viewBox",`0 0 ${w} ${H}`);s.setAttribute("aria-label",`이 달 누적 ${won(A[end])}, 지난달 같은 날 ${won(P[Math.min(end,P.length-1)])}`);
  const T=(x,y,t,c="var(--mute)",a="start")=>`<text x="${x}" y="${y}" fill="${c}" font-size="13" text-anchor="${a}">${t}</text>`;
  s.innerHTML=(B?`<path d="M2 ${Y(B)}H${w}" stroke="var(--red)" stroke-dasharray="4 5"/>${T(w-2,Y(B)-6,"예산","var(--red)","end")}`:"")+`<path d="${L(P)}" fill="none" stroke="var(--mute)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/><path d="${L(A)}L${X(end)} ${H-24}L2 ${H-24}Z" fill="var(--key)" opacity=".35"/><path d="${L(A)}" fill="none" stroke="var(--acc)" stroke-width="3.5" stroke-linejoin="round"/><circle cx="${X(end)}" cy="${Y(A[end])}" r="5" fill="var(--acc)"/>`+[1,10,20,n].map(d=>T(X(d),H-6,(()=>{const a=pStart(month);a.setDate(a.getDate()+d-1);return SD()>1?`${a.getMonth()+1}/${a.getDate()}`:d+"일"})(),"var(--mute)",d===1?"start":d===n?"end":"middle")).join("");
  const p=P[Math.min(end,P.length-1)];$("paceT").innerHTML=!P[P.length-1]?"지출 속도":A[end]>p?`지난달(점선)보다 빠르게 쓰고 있어요`:`지난달(점선)보다 천천히 쓰고 있어요`;if(!isNow()&&P[P.length-1])$("paceT").textContent="지난달(점선)과 비교한 지출"}
function drawStats(){
  const a=inMonth(month),b=inMonth(shift(month,-1)).filter(x=>!isNow()||nth(x.date)<=nth(new Date())),A=byCat(a),P=byCat(b),C=who?{}:prefs.catBudget||{},max=Math.max(1,...Object.values(A),...Object.values(C)),pos=Object.values(A).reduce((s,v)=>s+Math.max(0,v),0);
  drawWho();drawRegret();const cs=[...new Set([...CATS,...Object.keys(A)])].filter(c=>A[c]>0||C[c]).sort((x,y)=>(A[y]||0)-(A[x]||0));drawPace();
  $("share").hidden=!pos;$("share").innerHTML=cs.filter(c=>A[c]>0).map(c=>`<i class="dot" style="${hue(c)};height:100%;flex:${A[c]} 0 0"></i>`).join("");
  $("cats").innerHTML=(cs.some(c=>C[c])?'<p class="mute">막대의 세로선은 분류별 예산이에요.</p>':"")+cs.map(c=>{const v=A[c]||0,d=v-(P[c]||0),over=C[c]&&v>C[c];return`<button class="item" data-gocat="${esc(c)}">${ic(c)}<span class="t"><span class="row sp"><b>${esc(c)}</b><b class="num">${won(v)}</b></span>${bar(v,max,over,hue(c),C[c])}<small>${[pos?Math.round(v/pos*100)+"%":"",C[c]?(over?`<span class="bad">예산보다 ${W(v-C[c])} 초과</span>`:`예산 ${W(C[c]-v)} 남음`):"",b.length&&d?`지난달보다 ${W(Math.abs(d))} ${d>0?"↑":"↓"}`:""].filter(Boolean).map((t,i,l)=>`<span class="nb">${t}${i<l.length-1?" ·":""}</span>`).join(" ")}</small></span></button>`}).join("")||'<p class="mute">이 달에는 지출이 없어요.</p>';
  const inc=sum(inMonth(month,"수입")),out=sum(a),fm=Math.max(inc,out,1);$("flow").hidden=!inc;
  $("flowIn").innerHTML=[["수입",inc,"--h:222;--s:55%"],["지출",out,"--h:18;--s:55%"]].map(([k,v,st])=>`<div style="padding:8px 0"><div class="row sp"><span>${k}</span><b>${W(v)}</b></div>${bar(v,fm,false,st)}</div>`).join("")+`<p style="margin-top:12px">${inc>=out?`<b>${W(inc-out)}</b> 남았어요`:`<b class="bad">${W(out-inc)}</b> 더 썼어요`}</p>`;
  const ms=[5,4,3,2,1,0].map(i=>shift(month,-i)).map(m=>[m,sum(inMonth(m))]),mm=Math.max(1,...ms.map(x=>x[1]));
  $("months").innerHTML=ms.map(([m,v],i)=>`<button class="item" data-gomonth="${mk(m)}" style="padding:7px 0" aria-label="${m.getMonth()+1}월 ${won(v)}"><span style="width:36px;flex:none">${m.getMonth()+1}월</span><span class="t"><i style="display:block;height:26px;border-radius:6px;width:${Math.max(1,v/mm*100)}%;background:${i===5?"var(--key)":"var(--line)"}"></i></span><span class="num">${won(v)}</span></button>`).join("");
  const o={};for(const x of a)if(x.state==="ok"){const k=norm(x.name);(o[k]??={n:x.name,v:0,c:0,k:catOf(x)}).v+=x.net;if(x.net>0)o[k].c++}
  $("tops").innerHTML=Object.values(o).filter(x=>x.v>0).sort((x,y)=>y.v-x.v).slice(0,7).map(x=>`<button class="item" data-goname="${esc(x.n)}">${ic(x.k)}<span class="t"><b>${esc(x.n)}</b><small>${x.c}번${x.c>1?`, 한 번에 ${W(x.v/x.c)}쯤`:""}</small></span><span class="num">${won(x.v)}</span></button>`).join("")||'<p class="mute">이 달에는 지출이 없어요.</p>'}
function suggest(){
  const g={};for(const x of rows)if(x.state==="ok"&&x.type==="지출"&&x.net>0)(g[norm(x.name)]??=[]).push(x);
  return Object.values(g).filter(a=>{const ms=new Set(a.map(x=>mk(x.date))),v=a.map(x=>x.net);return ms.size>=2&&ms.size===a.length&&Math.max(...v)<=Math.min(...v)*1.1&&a[0].name!=="가맹점 미확인"&&!(prefs.fixed||[]).some(f=>norm(a[0].name).includes(norm(f.name)))}).slice(0,5).map(a=>a[0])}
function drawFixed(){
  const fs=fixedState(),sg=suggest(),all=fs.reduce((s,x)=>s+x.amount,0),paid=fs.filter(f=>f.hit).reduce((s,x)=>s+x.amount,0);
  $("fixed").innerHTML=(fs.length?`<p>매달 <b>${W(all)}</b> 중 ${W(all-paid)} 남았어요</p>${bar(paid,all)}<div style="margin-top:16px">${fs.map(f=>`<div class="item">${ic(guess(f.name))}<button class="bare fxe" data-editfix="${esc(f.id)}"><span class="t"><b>${esc(f.name)}</b><small class="${f.late?"bad":""}">${f.hit?`✓ ${f.hit.date.getDate()}일에 나갔어요`:f.late?`${f.d}일이 지났는데 내역이 없어요`:`${f.d}일 예정`}</small></span><span class="num">${won(f.amount)}</span></button><button class="bare" data-delfix="${esc(f.id)}" aria-label="${esc(f.name)} 지우기" style="padding:0;width:44px;margin-right:-13px;display:grid;place-items:center"><svg class="i" style="width:18px"><path d="M5 6l11 11M16 6L5 17"/></svg></button></div>`).join("")}</div>`:'<p class="mute">월세, 통신비, 구독처럼 매달 나가는 돈을 적어 두면, 하루에 쓸 수 있는 돈을 계산할 때 미리 빼요.</p>')+(sg.length?`<div class="note"><b>매달 반복되는 결제를 찾았어요</b>${sg.map(x=>`<div class="item">${ic(catOf(x))}<span class="t"><b>${esc(x.name)}</b><small>매달 ${x.date.getDate()}일쯤 ${W(x.amount)}</small></span><button data-sug="${esc(x.id)}">추가</button></div>`).join("")}</div>`:"");
  drawBooks();if($("cards").contains(document.activeElement))return;
  const o={},gross={},real=(prefs.real||{})[mk(month)]||{};for(const x of inMonth(month)){o[x.card]=(o[x.card]||0)+x.net;if(x.state==="ok")gross[x.card]=(gross[x.card]||0)+(x.cancel?-1:1)*(x.total??x.amount)}for(const c in prefs.cards||{})o[c]??=0;
  $("cards").innerHTML=Object.entries(o).sort((a,b)=>b[1]-a[1]).map(([c,v])=>{const t=(prefs.cards||{})[c]||0,g=gross[c]||0,w=real[c],df=w?w-g:0;return`<div style="padding:22px 0;border-bottom:1px solid var(--line)"><div class="row sp"><b>${esc(c)}</b><b class="num">${won(v)}</b></div>${t?bar(g,t):""}${c==="현금"&&!t&&!w?"":`<label class="row sp" style="margin-top:14px"><span class="mute">실적 목표${t?`<br>${g>=t?"✓ 채웠어요":`${W(t-g)} 더 쓰면 채워요`}`:""}</span><input data-card="${esc(c)}" class="won" inputmode="numeric" placeholder="없음" aria-label="${esc(c)} 실적 목표" style="width:130px;text-align:right" value="${t?t.toLocaleString():""}"></label><label class="row sp" style="margin-top:10px"><span class="mute">카드 앱에 나온 금액</span><input data-real="${esc(c)}" class="won" inputmode="numeric" placeholder="맞춰 보기" aria-label="${esc(c)} 카드 앱에 나온 금액" style="width:130px;text-align:right" value="${w?w.toLocaleString():""}"></label>`}${!w?"":!df?'<p style="margin-top:12px">✓ 카드 앱과 기록이 같아요</p>':df>0?`<p class="bad" style="margin-top:12px">기록이 ${W(df)} 적어요. 빠진 결제가 있을 수 있어요.</p><button data-miss="${df}" data-mcard="${esc(c)}" style="margin-top:10px">빠진 결제 추가</button>`:`<p class="bad" style="margin-top:12px">기록이 ${W(-df)} 많아요. 두 번 적혔거나 취소된 결제가 있는지 보세요.</p>`}</div>`}).join("")||'<p class="mute" style="padding:12px 0">이 달에 쓴 카드가 없어요.</p>'}
function drawSet(){
  drawColors();if(document.activeElement!==$("myNames"))$("myNames").value=(prefs.names||[]).join(", ");
  if(!$("budgetForm").contains(document.activeElement)&&!dirtyB)fillBudget(prefs.budget,prefs.catBudget||{});$("bgFill").hidden=!(sum(inMonth(shift(pm(new Date()),-1)))>0);
  $("rules").innerHTML=Object.entries(prefs.rules||{}).map(([k,c])=>`<div class="item">${ic(c)}<span class="t"><b>${esc(k)}</b><small>${esc(c)}</small></span><button data-delrule="${esc(k)}">지우기</button></div>`).join("")||'<p class="mute" style="padding:12px 0">아직 규칙이 없어요.</p>';
  const inc=Object.entries(prefs.inc||{}).filter(([k])=>k[0]!=="#");$("incBox").hidden=!inc.length;$("incs").innerHTML=inc.map(([k,v])=>`<div class="item"><span class="t"><b>${esc(k)}</b><small>${{수입:"수입",정산:"돌려받은 돈",제외:"합계에 안 넣음"}[v]}</small></span><button data-delinc="${esc(k)}">지우기</button></div>`).join("");
  $("myCats").innerHTML=(prefs.cats||[]).map(c=>`<div class="item">${ic(c.n)}<span class="t"><b>${esc(c.n)}</b><small>${c.w?.length?"자동으로 고르는 말: "+esc(c.w.join(", ")):"직접 고를 때만 써요"}</small></span><button data-delcat="${esc(c.n)}">지우기</button></div>`).join("")||'<p class="mute" style="padding:12px 0">아직 만든 분류가 없어요.</p>';
  if(document.activeElement!==$("startDay"))$("startDay").value=SD();
  if(!$("people").contains(document.activeElement)){const by={};for(const x of rows)if(x.by)(by[x.by]??=[]).push(x);
    $("people").innerHTML=Object.entries(by).map(([id,a])=>`<label style="display:block;margin-top:18px">${a.length}건을 적은 사람<input data-person="${esc(id)}" maxlength="12" placeholder="이름" value="${esc((prefs.people||{})[id]||"")}"><small class="mute" style="display:block;margin-top:6px">최근: ${esc(a[0].name)}, ${a[0].date.getMonth()+1}월 ${a[0].date.getDate()}일</small></label>`).join("")}
}
function drawWho(){const p=people();if(who&&!p.includes(who))who="";$("who").hidden=p.length<2||!["list","stats","cards"].includes(tab);$("who").innerHTML=["",...p].map(n=>`<button data-who="${esc(n)}" aria-pressed="${n===who}">${esc(n)||"함께"}</button>`).join("")}
function drawBulk(){
  document.body.classList.toggle("picking",!!sel&&tab==="list");$("bulk").hidden=!sel||tab!=="list";for(const k of["pickBtn","pickBtnW"])$(k).setAttribute("aria-pressed",!!sel);if(!sel)return;
  const a=rows.filter(x=>sel.has(x.id));$("bulkT").innerHTML=a.length?`<b>${a.length}건</b> · ${W(sum(a.filter(x=>x.type==="지출")))}`:"고칠 내역을 누르세요";for(const b of $("bulk").querySelectorAll("[data-bulk]"))b.disabled=!a.length&&b.id!=="bulkX"}
let dirtyB=false;
function fillBudget(t,c){$("bgTotal").value=t?t.toLocaleString():"";$("bgCats").innerHTML=CATS.map((k,i)=>`<label>${esc(k)}<input id="bg${i}" class="won" inputmode="numeric" value="${c[k]?c[k].toLocaleString():""}"></label>`).join("");if(Object.keys(c).length)$("bgMore").open=true}
function draw(){
  setCats();if(tab!=="list")sel=null;
  markTransfers();audit();
  document.querySelectorAll(".tab").forEach(t=>t.hidden=t.id!=="tab-"+tab);document.querySelectorAll("nav button").forEach(b=>b.dataset.tab===tab?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
  const todo=rows.filter(x=>x.state==="check").length+dupes().length+asks().length+gapsAll().length;$("badge").textContent=todo;$("badge").hidden=$("dot").hidden=!todo;
  $("when").textContent=loadedAt?new Date(loadedAt).toLocaleTimeString("ko-KR",{hour:"numeric",minute:"2-digit"})+"에 불러왔어요":"";$("add").hidden=tab!=="list"||!!sel;
  drawHero();drawWho();drawBulk();({list:drawList,stats:drawStats,fixed:drawFixed,cards:drawFixed}[tab]||drawSet)();openWant()}
function go(to){month=to;day="";draw();if(shift(month,-1)<since){since=shift(month,-6);load();draw()}}
/* 다른 화면에서 뒤로 가면 앱이 닫히지 않고 내역으로 돌아온다 */
function saveBudget(){const t=toNum($("bgTotal").value),c={};CATS.forEach((k,i)=>{const v=toNum($("bg"+i)?.value||"");if(v)c[k]=v});return savePrefs(n=>{n.budget=t;n.catBudget=c}).then(ok=>{if(ok){dirtyB=false;toast("예산을 저장했어요")}})}
const leaveBudget=t=>{if(tab==="budget"&&t!=="budget"&&dirtyB)toast("예산을 아직 저장하지 않았어요",saveBudget,"저장")};
function goTab(t){leaveBudget(t);if(t!=="fixed"&&fixing)fixForm();tab=t;side(false);draw();scrollTo(0,0);try{if(t!=="list"&&!history.state?.tab)history.pushState({tab:1},"");else if(t==="list"&&history.state?.tab)history.back()}catch{}}
addEventListener("popstate",()=>{if(!history.state?.tab&&tab!=="list"){leaveBudget("list");if(fixing)fixForm();tab="list";side(false);draw();scrollTo(0,0)}});
const wide=matchMedia("(min-width:1000px)");
function side(v){const was=document.body.classList.contains("open");document.body.classList.toggle("open",v);$("shade").hidden=!v;$("side").inert=!v&&!wide.matches;$("menu").setAttribute("aria-expanded",v);if(v)$("sideX").focus();else if(was&&!wide.matches)$("menu").focus({preventScroll:true})}
wide.addEventListener("change",()=>side(false));side(false);

/* ---------- 수정, 추가 ---------- */
const local=d=>dk(d)+"T"+p2(d.getHours())+":"+p2(d.getMinutes());
/* 나눠 낸 결제: base는 전체 금액, dep은 돌려받은 입금, extra는 다른 분류로 뗀 몫 */
let eJudge="",base=0,nShare=1,dep=new Set(),extra=[];
const shareOn=()=>nShare>1||dep.size>0;
const depList=()=>{const x=editing;if(!x)return[];return rows.filter(y=>dep.has(y.id)||(!y.forId&&!y.pair&&y!==x&&y.raw&&y.amount&&y.amount<=base&&!y.cancel&&y.dir==="in"&&y.type!=="수입"&&y.kind!=="제외"&&!(meRe&&meRe.test(y.key))&&y.date-x.date>-864e5&&y.date-x.date<31*864e5)).slice(0,12)};
function drawShare(){
  const x=editing;$("eShare").hidden=eType==="수입"||!!x?.cancel;const l=depList();
  $("eN").textContent=nShare+"명";$("eNm").disabled=nShare<2;
  $("eDeps").innerHTML=l.length?`<p style="margin:20px 0 4px">돌려받은 돈 묶기</p>`+l.map(y=>`<label class="sw"><span>${esc(y.name==="가맹점 미확인"?y.card:y.name)} · ${W(y.amount)}<small class="mute" style="display:block">${y.date.getMonth()+1}월 ${y.date.getDate()}일 ${esc(y.card)}</small></span><input type="checkbox" data-dep="${esc(y.id)}" ${dep.has(y.id)?"checked":""}></label>`).join(""):x?'<p class="mute" style="margin-top:18px">이 결제 뒤 한 달 안에 들어온 입금 알림이 있으면 여기에 나와요.</p>':"";
  $("eShareT").innerHTML=shareOn()?`총 ${W(base)} 중 내 몫 <b>${W(toNum($("eAmount").value))}</b>`:"나눠 냈거나 돌려받았어요";
  $("eShareX").hidden=!shareOn()}
function applyShare(){const back=rows.filter(y=>dep.has(y.id)).reduce((s,y)=>s+y.amount,0),v=dep.size?base-back:Math.round(base/nShare);$("eAmount").value=Math.max(0,v).toLocaleString();drawShare();drawSplit()}
function drawSplit(){
  const amt=toNum($("eAmount").value),used=extra.reduce((s,p)=>s+p.v,0);$("eSplitBox").hidden=!extra.length;$("eSplitAdd").textContent=extra.length?"분류 하나 더 나누기":"여러 분류로 나누기";
  if(!$("eSplits").contains(document.activeElement)||$("eSplits").children.length!==extra.length)$("eSplits").innerHTML=extra.map((p,i)=>`<div class="row" style="margin-top:12px;align-items:center"><select data-spc="${i}" aria-label="나눌 분류">${CATS.map(c=>`<option ${c===p.c?"selected":""}>${esc(c)}</option>`).join("")}</select><input data-spv="${i}" class="won grow" inputmode="numeric" placeholder="금액" aria-label="나눌 금액" value="${p.v?p.v.toLocaleString():""}"><button type="button" class="bare" data-spx="${i}" aria-label="빼기" style="width:44px;padding:0">✕</button></div>`).join("");
  $("eSplitT").innerHTML=amt-used>0?`나머지 ${W(amt-used)}은 ${esc(eCat||"위에서 고른 분류")}`:`<span class="bad">나눈 금액이 전체보다 크거나 같아요</span>`}
let opened={},eType="지출",eCat="",catTouched=false;
const form=()=>({name:$("eName").value.trim(),type:eType,amount:toNum($("eAmount").value),date:$("eDate").value,cat:eCat,judge:eJudge,memo:$("eMemo").value.trim(),split:extra.map(p=>p.c+":"+p.v).join(","),total:shareOn()?base:null,dep:[...dep].sort().join(),off:$("eOff").checked,fix:$("eFix").checked,card:$("eCard").value.trim()});
function drawPick(){
  $("eTypes").innerHTML=["지출","수입"].map(t=>`<button type="button" data-etype="${t}" aria-pressed="${t===eType}">${t}</button>`).join("");
  $("eJudgeBox").hidden=eType==="수입"||!!editing?.cancel;$("eJudge").innerHTML=[BAD,GOOD].map(t=>`<button type="button" data-ejudge="${t}" aria-pressed="${t===eJudge}">${t}</button>`).join("");
  $("eCatBox").hidden=$("eCatMore").hidden=eType==="수입";$("eMoreT").textContent=["결제 수단 "+($("eCard").value.trim()||"현금"),eType==="지출"?"나누기, 매달 나가는 돈, 메모":"메모"].join(" · ");$("eFixRow").hidden=eType==="수입"||!!editing?.cancel;$("eCats").innerHTML=[...new Set([...CATS,...(eCat?[eCat]:[])])].map(c=>`<button type="button" data-ecat="${esc(c)}" aria-pressed="${c===eCat}">${esc(c)}</button>`).join("");
  const n=norm($("eName").value),others=n?rows.filter(x=>x!==editing&&x.type==="지출"&&!x.fixedCat&&norm(x.name)===n).length:0;$("eRuleRow").hidden=!n;$("eRuleT").textContent=others?`같은 가맹점 ${others}건도 이 분류로`:"이 가맹점은 앞으로도 이 분류";drawShare();drawSplit()}
/* 직접 적은 내역 가운데 자주 쓴 것. 누르면 이름, 분류, 지난번 금액을 채운다 */
let quick=[];
function drawQuick(){
  const o={};if(!editing)for(const x of rows)if(!x.raw&&x.amount&&!x.off&&x.name!=="가맹점 미확인"){const g=o[norm(x.name)]??={x,c:0};g.c++}
  quick=Object.values(o).sort((a,b)=>b.c-a.c||b.x.date-a.x.date).slice(0,4).map(g=>g.x);
  $("eQuickBox").hidden=!quick.length;$("eQuick").innerHTML=quick.map((x,i)=>`<button type="button" data-quick="${i}">${esc(x.name)}</button>`).join("")}
/* 직접 추가할 때 날짜는 오늘, 어제 가운데 고르고, 다른 날이면 칸을 연다 */
let when="other";
const dayOf=()=>{const k=$("eDate").value.slice(0,10),n=new Date();return k===dk(n)?"today":k===dk(plus(n,-1))?"yest":"other"};
function drawDays(){$("eDays").hidden=!!editing;$("eDateT").textContent=editing?"날짜와 시각":"날짜";$("eDate").hidden=!editing&&when!=="other";
  $("eDays").innerHTML=[["today","오늘"],["yest","어제"],["other","다른 날"]].map(([k,t])=>`<button type="button" data-when="${k}" aria-pressed="${k===when}">${t}</button>`).join("")}
/* 고치던 내용이 있으면 닫기 전에 묻는다 */
const dirty=()=>JSON.stringify(form())!==JSON.stringify(opened)||$("eRule").checked;
function closeEdit(){if(!dirty()||confirm("저장하지 않고 닫을까요? 적은 내용은 사라져요."))$("dlg").close()}
const fixOf=n=>n&&(prefs.fixed||[]).find(f=>norm(n).includes(norm(f.name)));
function openEdit(x,pre={}){
  editing=x;eJudge=x?.judge||"";catTouched=!!x;eType=x?.type||"지출";eCat=x&&eType==="지출"?catOf(x):"";$("dlgT").textContent=x?"내역 수정":"직접 추가";$("eName").value=x&&x.name!=="가맹점 미확인"?x.name:"";$("eAmount").value=x?.amount!=null?x.amount.toLocaleString():"";
  const d=new Date();if(day&&!x){const[a,b,c]=day.split("-");d.setFullYear(a,b-1,c)}
  $("eDate").value=local(x?.date||d);$("eMemo").value=x?.memo||"";$("eOff").checked=!!(x?.off||x?.xfer);$("eRule").checked=false;$("eFix").checked=!!(x&&fixOf(x.name));$("eCard").value=x?x.card:keep("card")||"";$("eCardRow").hidden=!!x?.raw;
  const uniq=a=>[...new Set(a)].slice(0,60).map(c=>`<option value="${esc(c)}">`).join("");$("cardList").innerHTML=uniq(rows.map(r=>r.card));$("nameList").innerHTML=uniq(rows.map(r=>r.name));
  if(!x){if(pre.amount)$("eAmount").value=pre.amount.toLocaleString();if(pre.card)$("eCard").value=pre.card;if(pre.type)eType=pre.type;if(pre.date)$("eDate").value=local(pre.date)}else if(x.state==="check"&&x.hint)$("eAmount").value=x.hint.toLocaleString();
  dep=new Set(x?rows.filter(y=>y.forId===x.id).map(y=>y.id):[]);base=x?.total??(x?.raw&&x.type==="지출"&&x.parsed>x.amount?x.parsed:x?.amount)??toNum($("eAmount").value);nShare=x?.total&&!dep.size?Math.max(1,Math.round(x.total/Math.max(1,x.amount))):1;$("eShare").open=!!x?.total;
  extra=x?.split&&eType==="지출"?x.split.slice(1).map(p=>({...p})):[];if(extra.length){eCat=x.split[0].c;const t=x.split.reduce((s,p)=>s+p.v,0);if(t!==x.amount)extra.forEach(p=>p.v=Math.round(p.v*x.amount/t))}
  drawQuick();$("eDel").hidden=!x;$("eAmount").placeholder="0원";
  const fx=x?.state==="check"&&x.foreign;$("eForeign").hidden=!fx;$("eForeign").textContent=fx?`${fx} 결제예요. 카드 앱에 나온 원화 금액을 적어 주세요.`:"";$("eRaw").hidden=!x?.raw;$("eRaw").textContent=x?.raw?"받은 알림: "+x.raw:"";$("eErr").textContent="";when=x?"other":dayOf();$("eMore").classList.toggle("all",!!x);$("eMore").open=!!x;(x?$("eJudgeBox"):$("eNameL")).after($("eDateBox"));drawDays();drawPick();opened=form();$("dlg").showModal();$("dlg").scrollTop=0;(!x||x.state==="check"?$("eAmount"):$("dlgT")).focus()}
$("eName").oninput=()=>{if(!catTouched&&eType==="지출"){const n=$("eName").value.trim(),old=rows.find(r=>r.type==="지출"&&norm(r.name)===norm(n));eCat=n?(old?catOf(old):guess(n)):"";$("eAmount").placeholder=old&&!editing?`지난번 ${won(old.amount||0)}`:"0원"}drawPick()};
$("eAmount").addEventListener("input",()=>{if(!shareOn())base=toNum($("eAmount").value);drawShare();drawSplit()});
$("edit").addEventListener("submit",async e=>{
  e.preventDefault();const f=form(),x=editing,p={},bad=t=>{$("eErr").textContent=t};
  if(!f.amount){bad("금액을 적어 주세요.");$("eAmount").focus();return}if(!f.name){bad("가맹점이나 내용을 적어 주세요.");$("eName").focus();return}if(!f.date){bad("날짜를 골라 주세요.");return}
  const used=extra.reduce((s,p)=>s+p.v,0);extra=extra.filter(p=>p.v>0);f.split=extra.map(p=>p.c+":"+p.v).join(",");if(f.type==="지출"&&extra.length&&used>=f.amount){bad("나눈 금액이 전체 금액보다 작아야 해요.");return}
  if(!mcp){bad(SRV+"에 연결되지 않아 저장할 수 없어요.");return}
  const ch=k=>!x||f[k]!==opened[k];
  if(ch("name"))p["가맹점 수정"]=f.name;if(ch("amount")||x?.state==="check"||x?.state==="off"&&!x.off&&!f.off)p["금액 수정"]=f.amount;if(ch("type"))p["종류"]=f.type;if(f.type==="지출"&&(ch("cat")&&f.cat))p["분류 수정"]=f.cat;if(ch("memo"))p["메모"]=f.memo;if(x&&!x.raw&&ch("card"))p["앱"]=f.card||"현금";if(x?ch("judge"):f.judge)p["돈 평가"]=f.judge||null;
  if(f.type==="지출"&&(ch("split")||extra.length&&(ch("cat")||ch("amount"))))p["분류 나누기"]=extra.length?[{c:f.cat||guess(f.name),v:f.amount-used},...extra].map(q=>`${q.c}:${q.v}`).join(", "):null;
  if(x?ch("total"):f.total)p["원래 금액"]=f.total;
  if(ch("off"))p["합계 제외"]=f.off?"__YES__":"__NO__";if(ch("date")){p["date:날짜 수정:start"]=new Date(f.date).toISOString();p["date:날짜 수정:is_datetime"]=1}
  $("eSave").disabled=true;$("eSave").textContent="저장하고 있어요…";bad("");
  try{let undo=null;
    if(x){const L=[];
      try{if(Object.keys(p).length)L.push(await change(x.id,p));
        const was=new Set(rows.filter(y=>y.forId===x.id).map(y=>y.id));
        for(const id of dep)if(!was.has(id))L.push(await change(id,{"정산 대상":x.id}));for(const id of was)if(!dep.has(id))L.push(await change(id,{"정산 대상":null}))}
      catch(err){for(const u of L.reverse())await u?.(true);throw err}
      if(L.length)undo=async()=>{for(const u of L.reverse())await u?.(true);toast("되돌렸어요")}}
    else{p["앱"]=f.card||"현금";keep("card",p["앱"]);const r=unwrap(await mcp.callTool("Notion","notion-create-pages",{parent:{type:"data_source_id",data_source_id:SRC.slice(13)},allow_async:false,pages:[{properties:p}]})),pg=r?.pages?.[0];
      if(pg?.id){raws.push({...p,"알림 원문":"","기록 시각":new Date().toISOString(),url:"https://app.notion.com/p/"+pg.id.replace(/-/g,"")});rebuild();keepRows();const d=new Date(f.date);if(!inP(d))month=pm(d);draw();const nx=rows.find(r=>r.id===pg.id.replace(/-/g,""));if(nx)undo=async()=>{try{await trash(nx);toast("추가한 내역을 지웠어요")}catch(e){toast(why(e))}}}else load()}
    if($("eRule").checked&&f.type==="지출"&&f.cat)await savePrefs(n=>{(n.rules??={})[norm(f.name)]=f.cat});
    let done=x?"고쳤어요":"추가했어요";
    if(f.type==="지출"&&f.fix!==opened.fix){
      const old=fixOf(x?.name)||fixOf(f.name),day=new Date(f.date).getDate(),add={id:"f"+Date.now(),name:f.name,amount:f.amount,day},was=undo;
      if(f.fix?!old:old){
        if(await savePrefs(n=>{n.fixed=f.fix?[...(n.fixed||[]),add]:(n.fixed||[]).filter(q=>q.id!==old.id)})){
          done=f.fix?`매달 ${day}일 고정지출로 넣었어요`:"고정지출에서 뺐어요";
          undo=async()=>{await savePrefs(n=>{n.fixed=f.fix?(n.fixed||[]).filter(q=>q.id!==add.id):[...(n.fixed||[]),old]});if(was)await was();else toast("되돌렸어요")}}
        else done+=". 고정지출은 저장하지 못했으니 다시 켜 주세요."}}
    $("dlg").close();toast(done,undo)}
  catch(err){bad(whySave(err))}
  $("eSave").disabled=false;$("eSave").textContent="저장"});

/* ---------- 누르기 ---------- */
document.addEventListener("click",async e=>{
  if(e.target===$("dlg")){closeEdit();return}if(e.target===$("dlg2")||e.target===$("dlg3")){e.target.close();return}
  const b=e.target.closest("button");if(!b)return;const d=b.dataset;
  if(d.tab){goTab(d.tab);if(d.at)$(d.at).closest("section").scrollIntoView()}
  else if(d.color){setColor(d.color);savePrefs(n=>{n.color=d.color})}
  else if(d.when){when=d.when;if(when!=="other"){const n=new Date();if(when==="yest")n.setDate(n.getDate()-1);$("eDate").value=local(n)}drawDays();if(when==="other")$("eDate").focus()}
  else if(d.etype){eType=d.etype;drawPick()}
  else if(d.ecat){eCat=d.ecat;catTouched=true;drawPick()}
  else if(d.day){day=day===d.day?"":d.day;drawList()}
  else if(d.fcat!==undefined){fcat=d.fcat;drawList()}
  else if(d.off){showOff=!showOff;drawList()}
  else if(d.qall){qAll=!qAll;day="";drawList()}
  else if(d.gocat){fcat=d.gocat;day="";$("q").value="";view="list";goTab("list")}
  else if(d.goname){finding=true;$("q").value=d.goname;fcat="";day="";view="list";goTab("list")}
  else if(d.gomonth){$("dlg3").close();const[y,m]=d.gomonth.split("-");go(new Date(y,m-1,1))}
  else if(d.who!==undefined){who=d.who;draw()}
  else if(d.id&&sel){sel.has(d.id)?sel.delete(d.id):sel.add(d.id);b.setAttribute("aria-pressed",sel.has(d.id));drawBulk()}
  else if(d.jall)judgeAll();
  else if(d.judge!==undefined){const id=b.closest("[data-jid]").dataset.jid;d.judge?judge(id,d.judge):skipOne(id)}
  else if(d.quick){const x=quick[+d.quick];eType=x.type;eCat=x.type==="지출"?catOf(x):"";catTouched=true;$("eName").value=x.name;if(!toNum($("eAmount").value)){$("eAmount").value=x.amount.toLocaleString();base=x.amount}drawPick()}
  else if(d.ejudge){eJudge=eJudge===d.ejudge?"":d.ejudge;drawPick()}
  else if(d.gap){const g=gapsAll().find(g=>g.id===d.gap);if(g)openEdit(null,{amount:g.v,card:g.card,type:g.out?"지출":"수입",date:new Date(g.b.at-6e4)})}
  else if(d.nogap){if(await savePrefs(n=>{(n.gaps??=[]).push(d.nogap);n.gaps=n.gaps.slice(-200)}))toast("이 차이는 다시 묻지 않을게요",()=>savePrefs(n=>{n.gaps=n.gaps.filter(i=>i!==d.nogap)}))}
  else if(d.inc){const x=rows.find(r=>r.id===b.closest("[data-ask]").dataset.ask),k=incKey(x);if(await savePrefs(n=>{(n.inc??={})[k]=d.inc}))toast({수입:"수입에 넣었어요",정산:"돌려받은 돈이에요. 그 결제를 열어 묶으면 내 몫만 남아요",제외:"합계에 넣지 않아요"}[d.inc],()=>savePrefs(n=>{delete n.inc[k]}))}
  else if(d.delinc){const v=prefs.inc[d.delinc];if(await savePrefs(n=>{delete n.inc[d.delinc]}))toast("지웠어요. 다음에 다시 물어볼게요",()=>savePrefs(n=>{(n.inc??={})[d.delinc]=v}))}
  else if(d.ucat){const nm=b.closest("[data-uname]").dataset.uname,k=norm(nm);if(await savePrefs(n=>{(n.rules??={})[k]=d.ucat}))toast(`${nm}: ${d.ucat}`,()=>savePrefs(n=>{delete n.rules[k]}))}
  else if(d.quiet){keep("quiet",String(Math.max(...rows.filter(x=>x.raw).map(x=>+x.made))));draw()}
  else if(d.miss)openEdit(null,{amount:+d.miss,card:d.mcard})
  else if(d.spx!==undefined){extra.splice(+d.spx,1);drawSplit()}
  else if(d.bulk==="cat"){$("bCats").innerHTML=CATS.map(c=>`<button type="button" data-bcat="${esc(c)}">${esc(c)}</button>`).join("");$("dlg2").showModal()}
  else if(d.bcat){$("dlg2").close();bulk([...sel],x=>x.type==="수입"?null:change(x.id,{"분류 수정":d.bcat,"분류 나누기":null}),`‘${d.bcat}’ 분류로 바꿨어요`)}
  else if(d.bulk==="off")bulk([...sel],x=>change(x.id,{"합계 제외":"__YES__"}),"합계에서 뺐어요")
  else if(d.bulk==="del"){if(confirm(`${sel.size}건을 지울까요? ${BIN}`))bulk([...sel],trash,"지웠어요")}
  else if(d.bulk==="x"){sel=null;draw()}
  else if(d.delcat){const c=prefs.cats.find(c=>c.n===d.delcat);if(await savePrefs(n=>{n.cats=n.cats.filter(c=>c.n!==d.delcat)}))toast("분류를 지웠어요. 이미 정한 내역은 그대로예요",()=>savePrefs(n=>{(n.cats??=[]).push(c)}))}
  else if(d.id){const x=rows.find(r=>r.id===d.id);if(x)openEdit(x)}
  else if(d.dup){b.disabled=true;try{toast("하나를 합계에서 뺐어요",await change(d.dup,{"합계 제외":"__YES__"}))}catch(err){toast(why(err));b.disabled=false}}
  else if(d.both)savePrefs(n=>{(n.notDup??=[]).push(d.both);n.notDup=n.notDup.slice(-200)});
  else if(d.editfix){const f=prefs.fixed.find(f=>f.id===d.editfix);if(f)fixForm(f)}
  else if(d.delfix){if(fixing===d.delfix)fixForm();const o=prefs.fixed.find(f=>f.id===d.delfix);if(await savePrefs(n=>{n.fixed=n.fixed.filter(f=>f.id!==d.delfix)}))toast("고정지출을 지웠어요",()=>savePrefs(n=>{(n.fixed??=[]).push(o)}))}
  else if(d.delrule){const c=prefs.rules[d.delrule];if(await savePrefs(n=>{delete n.rules[d.delrule]}))toast("규칙을 지웠어요",()=>savePrefs(n=>{(n.rules??={})[d.delrule]=c}))}
  else if(d.sug){const x=rows.find(r=>r.id===d.sug);savePrefs(n=>{(n.fixed??=[]).push({id:"f"+Date.now(),name:x.name,amount:x.amount,day:x.date.getDate()})})}});
document.addEventListener("input",e=>{const t=e.target;if(t.classList?.contains("won")){const tail=t.value.length-(t.selectionStart??t.value.length),n=toNum(t.value);t.value=n?n.toLocaleString():"";const p=Math.max(0,t.value.length-tail);t.setSelectionRange(p,p)}if($("budgetForm").contains(t))dirtyB=true});
/* 결제 카드를 옆으로 밀어서 고르기: 왼쪽 아까워요, 오른쪽 잘 썼어요 */
let jx=null;$("judge").addEventListener("touchstart",e=>{const c=e.target.closest(".jcard");jx=c?{c,x:e.touches[0].clientX,y:e.touches[0].clientY,d:0}:null},{passive:true});
$("judge").addEventListener("touchmove",e=>{if(!jx)return;const dx=e.touches[0].clientX-jx.x,dy=e.touches[0].clientY-jx.y;if(!jx.d&&Math.abs(dy)>Math.abs(dx)){jx=null;return}jx.d=dx;jx.c.style.transform=`translateX(${dx}px)`;jx.c.dataset.go=dx>80?"good":dx<-80?"bad":""},{passive:true});
for(const t of["touchend","touchcancel"])$("judge").addEventListener(t,()=>{if(!jx)return;const{c,d}=jx;jx=null;if(t==="touchend"&&Math.abs(d)>80)judge(c.dataset.jid,d>0?GOOD:BAD);else{c.style.transform="";c.dataset.go=""}});
let tx=null;$("hero").addEventListener("touchstart",e=>{tx=[e.touches[0].clientX,e.touches[0].clientY]},{passive:true});$("hero").addEventListener("touchend",e=>{if(!tx)return;const dx=e.changedTouches[0].clientX-tx[0],dy=e.changedTouches[0].clientY-tx[1];tx=null;if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy)){if(dx>0)go(shift(month,-1));else if(!isNow())go(shift(month,1))}},{passive:true});
$("prev").onclick=()=>go(shift(month,-1));$("next").onclick=()=>go(shift(month,1));$("monthBtn").onclick=openMonths;$("reload").onclick=()=>{side(false);load()};$("retry").onclick=()=>{say(SRV+"에서 내역을 불러오고 있어요…");load()};$("menu").onclick=()=>side(true);$("sideX").onclick=$("shade").onclick=()=>side(false);document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("dlg").open)side(false)});let sx=null;$("side").addEventListener("touchstart",e=>{sx=e.touches[0].clientX},{passive:true});$("side").addEventListener("touchend",e=>{if(sx!==null&&sx-e.changedTouches[0].clientX>60)side(false);sx=null},{passive:true});$("add").onclick=()=>openEdit(null);$("eClose").onclick=closeEdit;$("dlg").addEventListener("cancel",e=>{if(e.target===$("dlg")){e.preventDefault();closeEdit()}});$("eye").onclick=()=>hideAmt(!document.body.classList.contains("hide-amt"));
$("find").onclick=()=>{finding=$("q").hidden;$("q").value="";if(!finding)fcat="";drawList();if(finding)$("q").focus()};$("segList").onclick=()=>{view="list";drawList()};$("segCal").onclick=()=>{view="cal";drawList()};$("q").oninput=drawList;
/* 고정지출 고치기: 추가하는 칸에 지금 값을 채워 넣는다. f가 없으면 추가로 되돌린다 */
function fixForm(f){fixing=f?.id||"";$("fxT").textContent=f?"고정지출 고치기":"고정지출 직접 추가";$("fxGo").textContent=f?"저장":"추가";$("fxX").hidden=!f;$("fxName").value=f?.name||"";$("fxAmount").value=f?f.amount.toLocaleString():"";$("fxDay").value=f?.day||"";$("fxBox").open=!!f;if(f){$("fxBox").scrollIntoView({block:"center"});$("fxAmount").focus({preventScroll:true})}}
$("fxX").onclick=()=>fixForm();
$("fixedForm").addEventListener("submit",async e=>{e.preventDefault();const a=toNum($("fxAmount").value);if(!a){toast("금액을 적어 주세요.");return}
  if(fixing){const id=fixing,old=prefs.fixed.find(f=>f.id===id),nw={name:$("fxName").value.trim(),amount:a,day:+$("fxDay").value},put=v=>savePrefs(n=>{n.fixed=(n.fixed||[]).map(f=>f.id===id?{...f,...v}:f)});document.activeElement?.blur();if(old&&await put(nw)){fixForm();toast("고정지출을 고쳤어요",()=>put(old))}return}
  if(await savePrefs(n=>{(n.fixed??=[]).push({id:"f"+Date.now(),name:$("fxName").value.trim(),amount:a,day:+$("fxDay").value})})){e.target.reset();$("fxBox").open=false;toast("고정지출을 추가했어요")}});
$("bgFill").onclick=()=>{const o=byCat(inMonth(shift(pm(new Date()),-1)));const r=v=>Math.ceil(v/1e4)*1e4,c={};for(const k in o)if(o[k]>0)c[k]=r(o[k]);const t=Object.values(c).reduce((s,v)=>s+v,0);if(!t){toast("지난달 내역이 없어요");return}fillBudget(t,c);dirtyB=true;toast("고친 뒤 ‘예산 저장’을 누르세요")};
$("budgetForm").addEventListener("submit",async e=>{e.preventDefault();document.activeElement?.blur();await saveBudget()});
$("nameForm").addEventListener("submit",async e=>{e.preventDefault();const v=$("myNames").value.split(",").map(t=>t.trim()).filter(t=>t.length>1);$("myNames").blur();if(await savePrefs(n=>{n.names=v}))toast("이름을 저장했어요")});
$("cards").addEventListener("change",e=>{const rc=e.target.dataset.real;if(rc!==undefined){const v=toNum(e.target.value),k=mk(month);e.target.blur();savePrefs(n=>{n.real??={};(n.real[k]??={})[rc]=v;if(!v)delete n.real[k][rc];for(const o of Object.keys(n.real).sort().slice(0,-3))delete n.real[o]});return}const c=e.target.dataset.card;if(c!==undefined){const v=toNum(e.target.value);e.target.blur();savePrefs(n=>{n.cards??={};if(v)n.cards[c]=v;else delete n.cards[c]})}});
const cell=v=>{v=String(v);if(/^[=+@-]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'};
const csvOf=l=>"\uFEFF날짜,종류,가맹점,금액,분류,카드,메모,돈 평가,합계 포함\r\n"+l.map(x=>[cell(local(x.date).replace("T"," ")),x.type,cell(x.name),x.state==="ok"?x.net:x.amount??"",cell(x.split&&x.type==="지출"?x.split.map(p=>p.c).join("+"):catOf(x)),cell(x.card),cell(x.memo),x.judge,x.state==="ok"?"예":"아니요"].join(",")).join("\r\n");
const saveCsv=async(t,name)=>{try{await dl.save({filename:`가계부-${name}.csv`,data:new Blob([t],{type:"text/csv"})})}catch{toast("저장이 취소됐어요")}};
$("csv").onclick=()=>saveCsv(csvOf(rows.filter(x=>inP(x.date)&&mine(x))),mk(month));
/* 전체 내역은 받아 오는 데 시간이 걸린다. 아이폰은 누른 직후에만 공유 창을 열 수 있어서, 늦어지면 한 번 더 누르게 한다 */
let allCsv="";
$("csvAll").onclick=async()=>{
  const b=$("csvAll"),done=()=>{const t=allCsv;allCsv="";b.textContent="전체 내역 저장";return saveCsv(t,"전체-"+dk(new Date()))};
  if(allCsv)return done();if(!mcp||loading)return toast("내역을 불러오고 있어요. 잠시 뒤 다시 눌러 주세요.");
  b.disabled=true;b.textContent="내역을 모으고 있어요…";
  try{const got=await fetchRows(new Date(2000,0,1)),keepR=raws;let n=0;
    raws=got;try{rebuild();n=rows.length;allCsv=csvOf(rows)}finally{raws=keepR;rebuild()}
    if(!n){allCsv="";b.textContent="전체 내역 저장";toast("저장할 내역이 없어요")}
    else if(navigator.userActivation?.isActive===true)await done();
    else b.textContent=`${n.toLocaleString()}건 준비됐어요. 눌러서 저장`}
  catch(e){b.textContent="전체 내역 저장";toast(why(e).replace("다시 불러와","다시 눌러"))}
  b.disabled=false};
/* 달 고르기 */
let yr=0;
function drawMonths(){
  const n=pm(new Date());$("yT").textContent=yr+"년";$("yNext").disabled=yr>=n.getFullYear();
  $("yMs").innerHTML=Array.from({length:12},(_,i)=>{const m=new Date(yr,i,1),a=pStart(m);return`<button type="button" data-gomonth="${mk(m)}" aria-pressed="${mk(m)===mk(month)}" ${m>n?"disabled":""}>${i+1}월${SD()>1?`<small>${a.getMonth()+1}.${a.getDate()}부터</small>`:""}</button>`}).join("")}
function openMonths(){yr=month.getFullYear();drawMonths();$("dlg3").showModal();$("yT").focus()}
$("yPrev").onclick=()=>{yr--;drawMonths()};$("yNext").onclick=()=>{yr++;drawMonths()};$("yNow").onclick=()=>{$("dlg3").close();go(pm(new Date()))};
$("pickBtn").onclick=$("pickBtnW").onclick=()=>{sel=sel?null:new Set();if(sel){view="list"}draw()};
$("eNp").onclick=()=>{if(!base){$("eErr").textContent="금액을 먼저 적어 주세요.";return}dep.clear();nShare=Math.min(30,nShare+1);applyShare()};$("eNm").onclick=()=>{dep.clear();nShare=Math.max(1,nShare-1);applyShare()};
$("eShareX").onclick=()=>{dep.clear();nShare=1;applyShare()};
$("eDeps").addEventListener("change",e=>{const id=e.target.dataset.dep;if(!id)return;e.target.checked?dep.add(id):dep.delete(id);nShare=1;const back=rows.filter(y=>dep.has(y.id)).reduce((s,y)=>s+y.amount,0);if(back>=base){dep.delete(id);$("eErr").textContent="묶은 입금이 결제 금액보다 크거나 같아요.";drawShare();return}$("eErr").textContent="";applyShare()});
$("eSplitAdd").onclick=()=>{extra.push({c:CATS.find(c=>c!==eCat&&!extra.some(p=>p.c===c))||"기타",v:0});drawSplit();$("eSplits").lastElementChild.querySelector("input").focus()};
$("eSplits").addEventListener("input",e=>{const i=e.target.dataset.spv;if(i!==undefined){extra[i].v=toNum(e.target.value);drawSplit()}});$("eSplits").addEventListener("change",e=>{const i=e.target.dataset.spc;if(i!==undefined)extra[i].c=e.target.value});
$("eCard").addEventListener("input",drawPick);
$("eDel").onclick=async()=>{const x=editing;if(!confirm(`‘${x.name}’ 내역을 지울까요? ${BIN}`))return;try{const u=await trash(x);$("dlg").close();toast("지웠어요",u)}catch(err){$("eErr").textContent=why(err)}};
$("b2X").onclick=()=>$("dlg2").close();
$("catForm").addEventListener("submit",async e=>{e.preventDefault();const n=$("ncName").value.trim(),w=$("ncWords").value.split(",").map(t=>t.trim()).filter(Boolean).slice(0,20);if(!n||/[,:]/.test(n)){toast("분류 이름에는 쉼표와 콜론을 쓸 수 없어요");return}if([...CATS,"수입"].includes(n)){toast("이미 있는 분류예요");return}if(await savePrefs(p=>{(p.cats??=[]).push({n,w})})){e.target.reset();document.activeElement?.blur();toast("분류를 만들었어요")}});
$("startDay").onchange=async e=>{const v=+e.target.value,cur=isNow();e.target.blur();if(await savePrefs(n=>{n.startDay=v})){if(cur)month=pm(new Date());day="";draw();toast(v===1?"매달 1일부터 계산해요":`매달 ${v}일부터 한 달로 계산해요`)}};
$("people").addEventListener("change",e=>{const id=e.target.dataset.person;if(id===undefined)return;const v=e.target.value.trim();e.target.blur();savePrefs(n=>{n.people??={};if(v)n.people[id]=v;else delete n.people[id]})});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&loadedAt&&Date.now()-loadedAt>6e4&&!$("dlg").open&&!sel)load()});
const paceRO=new ResizeObserver(()=>{if(tab==="stats")drawPace()});paceRO.observe($("pace"));

/* 푸시 알림을 눌러 들어왔을 때. 결제 알림은 그 결제를, 저녁 알림은 돌아보기를 연다 */
let want="",again=false,last="",lastAt=0;
function go2(h){
  const m=h.match(/^#(judge|pay-([\w-]+))$/);if(!m||last===h&&Date.now()-lastAt<1e4)return;last=h;lastAt=Date.now();
  if($("dlg").open)return;judgeFirst=m[1]==="judge";want=m[2]||"";again=false;finding=false;$("q").value="";fcat="";day="";sel=null;month=pm(new Date());view="list";if(tab!=="list")goTab("list");else draw();if(loadedAt)load()}
function arrive(){const h=location.hash;if(!/^#(judge|pay-)/.test(h))return;history.replaceState(history.state,"",location.pathname);go2(h)}
/* 주소 없이 열렸으면 서비스 워커가 적어 둔, 방금 누른 알림을 찾아간다 */
async function tapped(){if(!BOX||!keep("push")||document.hidden)return;try{const t=await Seal.saved.tap();if(!t)return;await Seal.saved.tap("");if(Date.now()-t.at<12e4)go2(t.go.slice(1))}catch{}}
document.addEventListener("visibilitychange",tapped);
function openWant(){
  if(!want||!loadedAt||loading||!prefsOk)return;const x=rows.find(x=>x.id===want);if(!x&&!again){again=true;load();return}want="";if($("dlg").open)return;if(x)openEdit(x);else toast("이 결제를 찾지 못했어요. 지웠거나 아직 도착하지 않았어요.")}
/* ---------- 시작 ---------- */
/* 아이폰 사파리는 확대 금지 설정을 무시할 수 있어서 직접 막는다 */
for(const t of["gesturestart","gesturechange"])document.addEventListener(t,e=>e.preventDefault(),{passive:false});
hideAmt(!!keep("hide"));
const hot=window.claude?.hot,boot=s=>{if(location.hash==="#help"){history.replaceState(null,"",location.pathname);goTab("help")}if(TABS[s?.tab]){tab=s.tab;view=s.view||"list";const[y,m]=s.month.split("-");month=new Date(y,m-1,1)}draw();arrive();tapped();if(s?.draft&&!s.id){openEdit(null);const v=s.draft;eType=v.type||"지출";eCat=v.cat||"";for(const[k,id]of[["name","eName"],["amount","eAmount"],["date","eDate"],["memo","eMemo"],["card","eCard"]])$(id).value=k==="amount"?(v[k]?v[k].toLocaleString():""):v[k]||"";drawPick()}};
addEventListener("hashchange",()=>{if(location.hash==="#help"){history.replaceState(history.state,"",location.pathname);goTab("help")}else arrive()});
hot?.snapshot?.(()=>({tab,view,month:mk(month),id:editing?.id,draft:$("dlg").open?form():null}));
if(hot?.ready)hot.ready(boot);else boot(hot?.data);
const use=n=>window.claude?.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);
use("mcp").then(m=>{mcp=m;if(m){fromCache=cached();if(fromCache){say("");draw()}load()}else say("이 화면에서는 "+SRV+"에 연결할 수 없어요.")});
use("db").then(async d=>{db=d;if(!d)return;const get=async()=>{try{const s=await d.doc("prefs/main").get();if(s.metadata?.fromCache&&!s.exists)throw 0;if(s.exists){const cur=isNow();prefs=structuredClone(s.data());if(cur)month=pm(new Date())}if(prefs.color)setColor(prefs.color);prefsOk=true;draw()}catch{return false}return true};if(!await get())setTimeout(get,3000)});
use("downloads").then(d=>{dl=d;$("csvs").hidden=$("csvT").hidden=!d;$("csvNo").hidden=!!d});
}
