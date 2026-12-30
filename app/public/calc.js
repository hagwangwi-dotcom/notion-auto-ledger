/* 내역을 읽어 금액을 계산하는 부분. 화면(app.js)과 푸시 알림(sw.js)이 함께 써서 같은 금액이 나온다.
   화면에 그리는 코드는 여기에 넣지 않는다 */
const BASE=["식비","카페","마트·편의점","교통","쇼핑","구독·통신","주거·공과금","의료","문화","교육","기타"];
const won=n=>Math.round(n).toLocaleString("ko-KR")+"원",p2=n=>String(n).padStart(2,"0"),mk=d=>d.getFullYear()+"-"+p2(d.getMonth()+1),dk=d=>mk(d)+"-"+p2(d.getDate());
const plain=s=>String(s||"").replace(/\\([^\w\s])/g,"$1"),norm=s=>s.replace(/\s/g,"").toUpperCase();
let raws=[],rows=[],prefs={},who="",month=new Date();
month=new Date(month.getFullYear(),month.getMonth(),1);
/* 한 달 시작일이 25일이면 12월 = 12/25~1/24. month는 그 기간이 시작하는 달의 1일 */
const SD=()=>prefs.startDay||1,pm=d=>new Date(d.getFullYear(),d.getMonth()-(d.getDate()<SD()?1:0),1),pk=d=>mk(pm(d)),pStart=m=>new Date(m.getFullYear(),m.getMonth(),SD()),
  nth=d=>Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-pStart(pm(d)))/864e5)+1,inP=(d,m=month)=>pk(d)===mk(m);
const person=x=>(prefs.people||{})[x.by]||"",people=()=>[...new Set(Object.values(prefs.people||{}).filter(Boolean))],mine=x=>!who||person(x)===who;
const sum=a=>a.reduce((s,x)=>s+x.net,0),shift=(d,n)=>new Date(d.getFullYear(),d.getMonth()+n,1),days=m=>Math.round((pStart(shift(m,1))-pStart(m))/864e5),isNow=()=>mk(month)===pk(new Date());

function toItem(r){
  const made=new Date(r["기록 시각"]),raw=plain(r["알림 원문"]),t=raw?Parser.text(raw,made):{amount:null,foreign:"",merchant:"",date:made,dir:"",bal:null,bill:""};
  const fix=typeof r["금액 수정"]==="number"?r["금액 수정"]:null,own=r["date:날짜 수정:start"],off=r["합계 제외"]==="__YES__";
  const name=plain(r["가맹점 수정"])||t.merchant||"가맹점 미확인",type=r["종류"]||"지출",amount=fix??t.amount;
  let state="ok";
  if(off||(t.ignored&&fix===null))state="off";else if(amount===null)state="check";
  const date=own?new Date(own.length<=10?own+"T00:00":own):t.date;
  const net=state!=="ok"?0:(t.cancel?-1:1)*amount;
  return{r,dir:t.dir,bal:t.bal,bill:t.bill,parsed:t.amount,at:t.date,kind:"",base:{state,type,net},judge:r["돈 평가"]||"",by:r["작성자"]||"",total:typeof r["원래 금액"]==="number"?r["원래 금액"]:null,forId:plain(r["정산 대상"]),split:readSplit(plain(r["분류 나누기"])),id:(String(r.url).match(/([0-9a-f]{32})(?:\?|$)/)||[])[1],made,date,raw,name,type,amount,foreign:t.foreign,state,off,cancel:!!t.cancel,key:raw.replace(/입출금 ?(알림|통장)?/g,""),card:plain(r["앱"])||"미지정",memo:plain(r["메모"]),fix,fixedCat:r["분류 수정"]||"",net}}
/* 내 계좌끼리 옮긴 돈 찾기: 받는 사람이 나이거나, 페이 충전이거나, 다른 앱에 같은 금액이 10분 안에 입금된 출금 */
let meRe=null;
function markTransfers(){
  for(const x of rows){Object.assign(x,x.base);x.xfer=x.kind=""}
  const names=(prefs.names||[]).map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")),me=names.length?new RegExp(`(${names.join("|")})(?! ?님| ?고객)|(${names.join("|")}) ?님? ?(에게|께|한테)`):null;
  meRe=me;for(const x of rows)x.pair=false;
  const ins=rows.filter(x=>x.key&&x.amount&&!x.cancel&&(x.dir==="in"||/충전/.test(x.key)&&!/출금|승인|결제/.test(x.key))),used=new Set();
  for(const x of [...rows].sort((a,b)=>a.made-b.made)){
    if(x.state!=="ok"||x.type!=="지출"||x.cancel||x.fix!==null||!/출금|이체|송금|보냈/.test(x.key)||/승인|결제/.test(x.key))continue;
    let why=me&&me.test(x.key)?"내 이름":/(페이|머니|토스) ?충전(?!소)/.test(x.key)?"충전":"";
    const m=ins.filter(y=>!used.has(y)&&y.amount===x.amount&&y.card!==x.card&&Math.abs(y.made-x.made)<=6e5).sort((a,b)=>Math.abs(a.made-x.made)-Math.abs(b.made-x.made))[0];
    if(m){used.add(m);m.pair=true;why=why||"입금 짝"}
    if(!why&&x.bill&&usesCard(x))why="카드값";
    if(why){x.xfer=why;x.state="off";x.net=0}}
  /* 들어온 돈: 월급은 수입으로, 처음 보는 이름은 한 번 묻고 기억한다 */
  for(const x of rows){
    if(x.dir!=="in"||x.state!=="off"||x.off||x.cancel||!x.amount||x.fix!==null||x.r["종류"]||x.pair||x.forId||me&&me.test(x.key))continue;
    const k=(prefs.inc||{})[incKey(x)]||(/급여|월급|상여|보너스|봉급|장학금|연금|환급|이자/.test(x.raw)?"수입":"묻기");x.kind=k;
    if(k==="수입"){x.type="수입";x.state="ok";x.net=x.amount}}}
const incKey=x=>x.name==="가맹점 미확인"?"#"+x.id:norm(x.name);
/* 통장에서 나간 카드값은, 그 카드로 쓴 돈이 이미 기록돼 있을 때만 뺀다 */
const usesCard=x=>{const b=x.bill,re=new RegExp(b+" ?(카드|[(]?[0-9]{4}|승인)");return rows.some(y=>y.dir==="pay"&&!y.cancel&&y.date<x.date&&x.date-y.date<62*864e5&&(y.card.includes(b)||re.test(y.key)))};
const guess=name=>(prefs.rules||{})[norm(name)]||(prefs.cats||[]).find(c=>(c.w||[]).some(w=>norm(name).includes(norm(w))))?.n||Parser.guess(name);
const catOf=x=>x.type==="수입"?"수입":x.fixedCat||guess(x.name);
/* 한 결제를 분류별로 나눈 몫. 금액이 바뀌어도 비율대로 나눈다 */
function parts(x){
  const a=x.type==="지출"&&x.split;if(!a)return[{c:catOf(x),v:x.net}];
  const t=a.reduce((s,p)=>s+p.v,0);let left=x.net;return a.map((p,i)=>{const v=i===a.length-1?left:Math.round(x.net*p.v/t);left-=v;return{c:p.c,v}})}
const byCat=list=>{const o={};for(const x of list)for(const p of parts(x))o[p.c]=(o[p.c]||0)+p.v;return o};
const readSplit=t=>{const a=String(t||"").split(",").map(s=>s.match(/^\s*(.+?)\s*:\s*([0-9]+)\s*$/)).filter(Boolean).map(m=>({c:m[1],v:+m[2]})).filter(p=>p.v>0);return a.length>1?a:null};
const inMonth=(m,type="지출")=>rows.filter(x=>x.type===type&&inP(x.date,m)&&mine(x));
/* 새 웹앱이 설정을 넣어 두는 줄은 내역이 아니다 */
function rebuild(){rows=raws.filter(r=>plain(r["앱"])!=="가계부 앱 설정").map(toItem).sort((a,b)=>b.date-a.date)}
const GOOD="잘 썼어요",BAD="아까워요",judged=x=>x.judge===GOOD||x.judge===BAD;
/* 고를 수 있는 결제: 취소와 고정지출은 빼고 내가 쓴 돈만 */
const canJudge=x=>x.state==="ok"&&x.type==="지출"&&x.net>0&&mine(x)&&!(prefs.fixed||[]).some(f=>norm(x.name).includes(norm(f.name)));
