/* 푸시 알림을 보내는 부분 (웹 푸시 표준 RFC 8291, 8292).
   금액이나 가게 이름은 넣지 않는다. 어떤 알림인지만 보내고, 내용은 받은 기기가 내역을 풀어서 직접 계산한다 */
const enc=new TextEncoder(),C=crypto.subtle,EC={name:"ECDH",namedCurve:"P-256"},SIGN={name:"ECDSA",namedCurve:"P-256"};
export const url64=u=>{let s="";for(const x of new Uint8Array(u))s+=String.fromCharCode(x);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"")};
const un=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const cat=(...a)=>{const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){o.set(x,i);i+=x.length}return o};
const hkdf=async(salt,key,info,n)=>new Uint8Array(await C.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},await C.importKey("raw",key,"HKDF",false,["deriveBits"]),n*8));

/* 브라우저 회사의 푸시 서버로만 보낸다. 아무 주소나 받으면 이 서버로 다른 곳을 두드릴 수 있다. test 는 내 컴퓨터에서 시험할 때만 쓴다 */
const HOSTS=/^([a-z0-9-]+\.)*push\.apple\.com$|^fcm\.googleapis\.com$|^([a-z0-9-]+\.)*push\.services\.mozilla\.com$|^([a-z0-9-]+\.)*notify\.windows\.com$/;
export const allowed=(s,test)=>{let u;try{u=new URL(s)}catch{return false}return s.length<1000&&(u.protocol==="https:"&&!u.port&&!u.username&&HOSTS.test(u.hostname)||!!test&&u.origin===test)};

export async function newKey(){const k=await C.generateKey(SIGN,true,["sign"]);return{pub:url64(await C.exportKey("raw",k.publicKey)),priv:JSON.stringify(await C.exportKey("jwk",k.privateKey))}}

async function seal(sub,text){
  const to=un(sub.p256dh),me=await C.generateKey(EC,true,["deriveBits"]),mine=new Uint8Array(await C.exportKey("raw",me.publicKey)),salt=crypto.getRandomValues(new Uint8Array(16));
  const ecdh=new Uint8Array(await C.deriveBits({name:"ECDH",public:await C.importKey("raw",to,EC,false,[])},me.privateKey,256));
  const ikm=await hkdf(un(sub.auth),ecdh,cat(enc.encode("WebPush: info\0"),to,mine),32);
  const [k,iv]=await Promise.all([hkdf(salt,ikm,enc.encode("Content-Encoding: aes128gcm\0"),16),hkdf(salt,ikm,enc.encode("Content-Encoding: nonce\0"),12)]);
  const ct=new Uint8Array(await C.encrypt({name:"AES-GCM",iv},await C.importKey("raw",k,"AES-GCM",false,["encrypt"]),cat(enc.encode(text),new Uint8Array([2]))));
  return cat(salt,new Uint8Array([0,0,16,0,65]),mine,ct)}

/* 보낸 결과: ok 보냄, gone 더는 없는 기기, fail 이번에는 못 보냄 */
export async function send(key,sub,data){
  try{
    const part=o=>url64(enc.encode(JSON.stringify(o))),t=part({typ:"JWT",alg:"ES256"})+"."+part({aud:new URL(sub.endpoint).origin,exp:Math.floor(Date.now()/1e3)+36e3,sub:"https://hagwangwi-dotcom.github.io/notion-auto-ledger/"});
    const sig=await C.sign({name:"ECDSA",hash:"SHA-256"},await C.importKey("jwk",JSON.parse(key.priv),SIGN,false,["sign"]),enc.encode(t));
    const r=await fetch(sub.endpoint,{method:"POST",redirect:"manual",signal:AbortSignal.timeout(1e4),headers:{authorization:`vapid t=${t}.${url64(sig)}, k=${key.pub}`,"content-encoding":"aes128gcm","content-type":"application/octet-stream",ttl:"43200",urgency:"normal"},body:await seal(sub,JSON.stringify(data))});
    return r.ok?"ok":r.status===404||r.status===410?"gone":"fail"}catch{return"fail"}}
