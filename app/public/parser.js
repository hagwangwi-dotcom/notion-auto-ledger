/* 알림 문구 해석 규칙. 기본은 노션 수식과 같고, 돈의 방향과 잔액은 웹앱에서만 읽습니다. */
const Parser=(()=>{
const ISS="(KB ?국민|국민|KB|신한|삼성|현대|롯데|우리|하나|NH ?농협|농협|NH|BC|비씨|씨티|IBK ?기업|IBK|기업|카카오|토스|케이|네이버|수협|새마을|우체국|SC제일)";
/* 돈: 5,000원, 1만원, 3만 5천원, 1만 5,000원, ₩4,500. '1234 천원김밥'을 돈으로 읽지 않게 숫자와 단위(만, 천)는 붙어 있어야 한다 */
const WON="(?:[₩￦] *)?(?:[0-9][0-9,.]*[백천만억][0-9,. 백천만억]*원|[0-9][0-9,]* *원)|[₩￦] *[0-9][0-9,]*";
const UNIT={"백":100,"천":1e3,"만":1e4,"억":1e8};
function toWon(s){
  let all=0,part=0,n=0;
  for(const k of s.match(/[0-9][0-9,.]*|[백천만억]/g)){const u=UNIT[k];if(!u)n=parseFloat(k.replace(/,/g,""));else if(u<1e4){part+=n*u;n=0}else{all+=(part+n)*u;part=n=0}}
  return Math.round(all+part+n)}
const BAL=`(누적|잔액|한도|잔여|이용 ?가능|적립|할인)[^0-9|]{0,12}(?:${WON}|[0-9,]+ *(P|점)?)`;
const CUR="USD|EUR|JPY|CNY|GBP|HKD|TWD|THB|VND|SGD|AUD|CAD";
const IGN=/알림 ?해지|리워드 ?[0-9]+건|캐시백을 ?확인|인증 ?번호|인증 ?코드|[(]광고[)]|결제 ?예정|결제 ?대금|이용 ?대금|청구 ?금액|청구서|명세서|거절|승인 ?실패|결제 ?실패|한도 ?초과|잔액 ?부족|원 ?이상|결제하면/;
const PAY=/승인|결제|출금|사용|이용|취소/;
const FOR=new RegExp(`(${CUR}) *[0-9][0-9,.]*|[0-9][0-9,.]* *(${CUR}|달러|유로|엔|위안)`);
const strip=["Web발신","[0-9*]+-[0-9*]+-[0-9*-]+",ISS+" ?(입금|출금)",BAL,ISS+" ?(카드|체크|은행|뱅크|페이|[(]?[0-9])[^|원]{0,20}?(승인 ?취소|취소 ?승인|승인|취소|출금)","에서 ",FOR.source,WON,"[(][월화수목금토일][)]","[0-9]{1,2} ?[/.월-] ?[0-9]{1,2}일? *[|]? *[0-9]{1,2}:[0-9]{2}","[0-9]{1,2}:[0-9]{2}","일시불|[0-9]{1,2} ?개월 ?할부|[0-9]{1,2} ?개월|할부","[가-힣][*]{1,2}[가-힣]?","[가-힣]{2,4} ?님(?![가-힣])","입금","[(][0-9*]+[)] ?님?",ISS+" ?(은행|뱅크|페이|Pay)? ?(체크카드|신용카드|카드|체크|은행|뱅크|페이|Pay)([^가-힣A-Za-z]|$)","(해외|국내|체크카드|신용카드)? ?(승인 ?취소|취소 ?승인|결제 ?취소|승인|결제|출금|취소) ?(금액)? ?(이 |가 )?(완료)? ?(되었습니다|되었어요|됐습니다|됐어요|했습니다|했어요|하였습니다|됨)?","[(]?[0-9*]{4}[)]?( |[|]|$)"].map(p=>new RegExp(p,"g"));
const CAT=[["주거·공과금",/월세|전세|관리비|도시가스|전기요금|한국전력|한전|수도요금|상하수도/],["교육",/학원|인강|등록금|수강|교육원|유데미|UDEMY|인프런/],["구독·통신",/넷플릭스|유튜브|멜론|티빙|웨이브|디즈니|애플|통신|텔레콤|유플러스|NETFLIX|YOUTUBE|GOOGLE|APPLE|SPOTIFY|OPENAI|ANTHROPIC|CLAUDE/],["카페",/스타벅스|투썸|이디야|메가커피|메가엠지씨|컴포즈|빽다방|커피|카페|공차|베이커리|파리바게|뚜레쥬르|COFFEE|CAFE/],["마트·편의점",/이마트|홈플러스|롯데마트|코스트코|하나로마트|GS25|(^|[^A-Z])CU(?![A-Z])|씨유|세븐일레븐|마트|슈퍼|편의점|컬리|다이소/],["교통",/택시|카카오 ?T|티머니|버스|지하철|코레일|KTX|SRT|주유|주차|충전소|하이패스|항공|쏘카/],["식비",/배달의민족|우아한형제들|요기요|쿠팡이츠|맥도날드|버거|치킨|피자|김밥|식당|분식|국밥|떡볶이|고기|스시|반점|푸드|학식/],["쇼핑",/쿠팡|네이버|11번가|지마켓|G마켓|옥션|무신사|올리브영|백화점|아울렛|유니클로|이케아|알리|테무/],["의료",/병원|의원|약국|치과|안과|피부과/],["문화",/CGV|메가박스|시네마|문고|알라딘|YES24|예스24|서점|노래|PC방|헬스|STEAM|인터파크/]];
/* 돈의 방향: pay 결제, out 보낸 돈, in 들어온 돈 */
const OUT=/출금|송금했|송금 ?완료|이체했|이체 ?완료|(에게|께|한테)(?!서)[^|]*(보냈|송금)/,IN=/입금|받았|들어왔|보냈|보내셨/;
const flow=t=>/출금/.test(t)?"out":/승인|결제|사용/.test(t)?"pay":OUT.test(t)?"out":IN.test(t)?"in":"";
const BILL=/(삼성|현대|롯데|신한|국민|KB|우리|하나|비씨|BC|농협|NH|씨티|IBK|기업) ?카드/;
const guess=m=>(CAT.find(c=>c[1].test(m.toUpperCase()))||["기타"])[0];
function when(t,made){
  let m=t.match(/([0-9]{1,2}) ?[/.월-] ?([0-9]{1,2})일? *(?:[(][가-힣][)])? *[|]? *([0-9]{1,2}):([0-9]{2})/);
  if(!m||+m[1]<1||+m[1]>12||+m[2]<1||+m[2]>31||+m[3]>23)return made;
  const d=new Date(made.getFullYear(),m[1]-1,+m[2],+m[3],+m[4]);
  if(d-made>864e5)d.setFullYear(d.getFullYear()-1);return d}
function text(raw,made){
  const t=raw.replace(/입출금 ?(알림|통장)?/g,"").replace(/[\n\r\t"\\]+/g," | "),r={amount:null,foreign:"",merchant:"",cancel:/취소/.test(t),date:when(t,made)};
  r.dir=IGN.test(t)?"":flow(t);r.ignored=IGN.test(t)||r.dir==="in"||(!PAY.test(t)&&r.dir!=="out");
  const b=t.match(new RegExp(`잔액 ?:? ?([-−]?)(${WON})`));r.bal=b?(b[1]?-1:1)*toWon(b[2]):null;r.bill=r.dir==="out"&&(t.match(BILL)||[])[1]||"";
  const x=t.replace(new RegExp(BAL,"g"),"|"),w=x.match(WON);
  if(w)r.amount=toWon(w[0]);else r.foreign=(x.match(FOR)||[""])[0].trim();
  /* 카드사 목록에 없는 카드 이름이 먼저 나오면, 뒤에 있는 가게 이름을 쓴다 */
  const names=strip.reduce((a,p)=>a.replace(p,"|"),t).split("|").map(s=>s.replace(/^[^0-9A-Za-z가-힣(]+|[^0-9A-Za-z가-힣)]+$/g,"")).filter(s=>s.length>=2&&!/^(해외|국내)? ?(체크|신용|선불|교통)? ?카드$/.test(s)&&/[가-힣A-Za-z]/.test(s));r.merchant=names.find(s=>!/[가-힣A-Za-z] ?카드$/.test(s))||names[0]||"";
  if(r.dir==="in"||r.dir==="out"){const p=t.match(/([가-힣A-Za-z*]{2,20}) ?님(이|께서|에게|께|한테|으로부터)/);if(p)r.merchant=p[1];else if(!r.merchant&&r.bill)r.merchant=r.bill+"카드"}
  return r}
return{text,guess}})();
globalThis.Parser=Parser; // 서버(app/box.js)와 푸시 알림(sw.js)에서도 쓴다
