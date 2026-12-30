/* 푸시 알림을 받는 부분. 앱이 꺼져 있어도 아이폰이 깨워서 실행한다.
   서버는 어떤 알림인지만 알려주고, 금액은 여기서 내역을 받아 풀고 앱과 같은 코드(calc.js)로 계산한다 */
importScripts("seal.js","parser.js","calc.js");
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));

const PLAIN={hello:["푸시 알림을 켰어요","이렇게 알려드릴게요."],pay:["새 결제가 적혔어요","눌러서 확인해 보세요."],judge:["오늘 쓴 돈, 잘 썼나요?","‘잘 썼어요’나 ‘아까워요’로 골라 보세요."],week:["지난주 요약이 나왔어요","눌러서 확인해 보세요."]};
async function load(now){
  const K=await Seal.saved.get();if(!K)throw 0;const i=await Seal.info(K),read=Seal.opener(K,async()=>i);
  prefs=await Seal.prefs(K,i);month=pm(now);const since=+pStart(shift(month,-2)),got=[];let c="";
  for(let n=0;n<20;n++){const r=await Seal.call(K,"GET",`rows?since=${since}${c&&"&cursor="+c}`);got.push(...await Promise.all(r.rows.map(async x=>Seal.row(x,await read(x)))));if(!r.more)break;const z=r.rows.at(-1);c=z.at+"."+z.id}
  raws=got;rebuild();markTransfers()}
function pay(id){
  const x=rows.find(x=>x.id===id);if(!x)return PLAIN.pay;
  if(x.state==="check")return["금액을 적어 주세요",[x.foreign,x.name].filter(Boolean).join(" · ")];
  const t=`${won(x.amount)}${x.cancel?" 취소":""} · ${x.name}`;
  if(x.state==="off")return[t,x.xfer==="카드값"?"카드값이라 합계에서 뺐어요.":"내 돈을 옮긴 것으로 보고 합계에서 뺐어요."];
  const L=inMonth(month),spent=sum(L),B=+(prefs.budget||0),per=SD()>1?"이 기간에":"이번 달",left=!B?"":spent>B?` 예산을 ${won(spent-B)} 넘었어요.`:` 예산이 ${won(B-spent)} 남았어요.`;
  /* 이 결제로 예산의 80%나 전부를 처음 넘었으면 제목으로 알린다. 앞 결제 알림 뒤에 직접 적은 현금도 함께 센다 */
  if(B&&L.includes(x)){
    const prev=Math.max(0,...L.filter(y=>y.raw&&y.made<x.made).map(y=>+y.made)),was=sum(L.filter(y=>+y.made<=prev)),then=sum(L.filter(y=>y.made<=x.made)),hit=n=>was<=n&&then>n&&spent>n;
    const h=hit(B)?`${SD()>1?"이 기간":"이번 달"} 예산을 넘었어요`:spent<=B&&hit(B*.8)?`${SD()>1?"이 기간":"이번 달"} 예산의 80%를 넘게 썼어요`:"";
    if(h)return[h,`${t}.${left}`]}
  return[t,`${per} ${won(spent)} 썼어요.${left}`]}
function week(now){
  const end=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7),at=n=>new Date(end.getFullYear(),end.getMonth(),end.getDate()-n),of=(a,b)=>rows.filter(x=>x.type==="지출"&&x.state==="ok"&&x.date>=a&&x.date<b);
  const L=of(at(7),end),s=sum(L),old=of(at(14),at(7)),d=s-sum(old),top=Object.entries(byCat(L)).sort((a,b)=>b[1]-a[1])[0],bad=sum(L.filter(x=>x.judge===BAD));
  if(!L.length)return["지난주에는 적힌 결제가 없어요","카드를 썼다면 단축어 자동화가 켜져 있는지 확인해 주세요."];
  return[`지난주에 ${won(s)} 썼어요`,[old.length&&d?`그 전주보다 ${won(Math.abs(d))} ${d>0?"더":"덜"} 썼어요.`:"",top?.[1]>0?`${top[0]}에 ${won(top[1])}으로 가장 많이 썼어요.`:"",bad>0?`아까운 돈은 ${won(bad)}이에요.`:""].filter(Boolean).join(" ")]}
/* 지난 하루 동안 적힌 것 가운데 아직 고르지 않은 결제. 앱에서 넘긴 것은 다시 묻지 않는다 */
async function judge(now){
  const skip=new Set(await Seal.saved.skip().catch(()=>0)||[]),L=rows.filter(x=>canJudge(x)&&!judged(x)&&!skip.has(x.id)&&+x.made>now-864e5&&x.date>=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6)).sort((a,b)=>b.net-a.net);
  if(!L.length)return["오늘은 더 고를 결제가 없어요","모두 골랐거나 합계에 넣은 결제가 없어요."];
  return[PLAIN.judge[0],`${L[0].name} ${won(L[0].net)}${L.length>1?` 등 ${L.length}건을`:" 결제를"} ‘잘 썼어요’나 ‘아까워요’로 골라 보세요.`]}
/* 아이폰은 푸시를 받고 아무것도 안 띄우면 알림을 끊는다. 계산을 못 해도 짧은 문구는 꼭 띄운다 */
let line=Promise.resolve();
async function show(d){
  let m=PLAIN[d.k]||PLAIN.pay;
  const make={pay:()=>pay(d.id),judge,week}[d.k];
  if(make)try{const now=new Date();m=await Promise.race([load(now).then(()=>make(now)),new Promise((_,no)=>setTimeout(no,15e3))])}catch{}
  await self.registration.showNotification(m[0],{body:m[1],icon:"icon-192.png",tag:d.k==="pay"?"pay-"+(d.id||Date.now()):d.k,data:{go:d.k==="pay"&&/^[\w-]+$/.test(d.id||"")?"/#pay-"+d.id:d.k==="judge"?"/#judge":"/"}})}
self.addEventListener("push",e=>{let d={k:"pay"};try{d=e.data.json()}catch{}e.waitUntil(line=line.catch(()=>{}).then(()=>show(d)))});
self.addEventListener("notificationclick",e=>{e.notification.close();const go=e.notification.data?.go||"/";
  /* 아이폰이 주소를 빼고 첫 화면만 열 때도 있어서, 누른 알림을 적어 두면 앱이 찾아간다 */
  const tap=go==="/"?0:Seal.saved.tap(go).catch(()=>{});
  e.waitUntil(Promise.all([tap,self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async L=>{const w=L[0];if(!w)return self.clients.openWindow(go);await w.focus().catch(()=>{});return w.navigate(go).catch(()=>self.clients.openWindow(go)).catch(()=>{})})]))});
