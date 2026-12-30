/* 노션 없이 쓰는 내역을 잠그고 푸는 부분. 화면(box.js)과 푸시 알림(sw.js)이 함께 쓴다. 서버 쪽 짝은 app/box.js 의 seal */
const Seal=(()=>{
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

/* 서버가 준 줄을 푼다. p 는 단축어로 온 알림, k 는 앱에서 적거나 고친 내역 */
const info=async K=>{const i=await call(K,"GET","info");i.key=await S.importKey("pkcs8",await open(K.aes,"priv",i.priv),EC,false,["deriveBits"]);return i};
const opener=(K,info)=>async r=>JSON.parse(D.decode(r.data[0]==="p"?await unseal((await info()).key,r.id,r.data):await open(K.aes,r.id,r.data)));
const TEXT=["앱","알림 원문","가맹점 수정","메모","정산 대상","분류 나누기"];
const row=(r,o)=>{const x={...o,url:"/#"+r.id,"기록 시각":new Date(r.at).toISOString(),"작성자":""};for(const k of TEXT)if(x[k])x[k]=String(x[k]).replace(/\\/g,"\\\\");return x};
const prefs=async(K,i)=>i.meta?JSON.parse(D.decode(await open(K.aes,"meta",i.meta))):{};
/* 푸시 알림이 왔을 때 앱이 꺼져 있어도 내역을 풀 수 있게, 푸시를 켠 기기에만 열쇠를 넣어 둔다. 열쇠는 꺼내 볼 수 없는 형태다 */
const db=f=>new Promise((ok,no)=>{const q=indexedDB.open("ledger-push",1);q.onupgradeneeded=()=>q.result.createObjectStore("k");q.onerror=()=>no(q.error);
  q.onsuccess=()=>{const d=q.result,t=d.transaction("k","readwrite"),x=f(t.objectStore("k"));t.oncomplete=()=>{d.close();ok(x.result)};t.onabort=t.onerror=()=>{d.close();no(t.error)}}});
const saved={get:()=>db(s=>s.get("K")),set:K=>db(s=>s.put({id:K.id,read:K.read,aes:K.aes},"K")),clear:()=>db(s=>s.clear()),skip:v=>db(s=>v?s.put(v,"skip"):s.get("skip")),tap:v=>db(s=>v===undefined?s.get("tap"):v?s.put({go:v,at:Date.now()},"tap"):s.delete("tap"))};
return{prefs,saved,S,E,D,hex,b64,fail,EC,FORM,newCode,keys,lock,open,call,info,opener,row}})();
