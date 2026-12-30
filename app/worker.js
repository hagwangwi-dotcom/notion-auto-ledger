/* 화면 파일은 public/ 에서 그대로 나가고, /api/* 요청만 여기로 온다.
   브라우저가 노션에 바로 요청할 수 없어서 대신 전달만 한다. 토큰과 내역은 저장하지도, 기록에 남기지도 않는다. */
import{box}from"./box.js";
export{Box}from"./box.js"; // 노션 없이 쓰는 사람의 내역 보관. 아래 노션 전달과 섞지 않는다
const ID="[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}";
const ALLOW=[["POST","search"],["GET",`databases/${ID}`],["PATCH",`databases/${ID}`],["POST",`databases/${ID}/query`],["POST","pages"],["PATCH",`pages/${ID}`],["GET",`blocks/${ID}`],["PATCH",`blocks/${ID}`],["GET",`blocks/${ID}/children`]].map(([m,p])=>[m,new RegExp(`^${p}$`)]);
const out=(status,body,extra={})=>new Response(body,{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...extra}});
export default{async fetch(req,env,ctx){
  const url=new URL(req.url),path=url.pathname.replace(/^\/api\//,"");
  if(url.pathname.startsWith("/box/"))return box(req,env,url,ctx);
  if(!url.pathname.startsWith("/api/"))return env.ASSETS.fetch(req);
  if(!ALLOW.some(([m,p])=>m===req.method&&p.test(path)))return out(404,'{"message":"없는 주소"}');
  const origin=req.headers.get("origin"),token=req.headers.get("x-notion-token")||"";
  if(origin&&origin!==url.origin)return out(403,'{"message":"다른 사이트에서 온 요청"}');
  if(!/^(ntn_|secret_)[A-Za-z0-9]{10,200}$/.test(token))return out(401,'{"message":"토큰 없음"}');
  let body;if(req.method!=="GET"){body=await req.text();if(body.length>2e5)return out(413,'{"message":"너무 큰 요청"}')}
  const q=new URLSearchParams();if(req.method==="GET")for(const k of["page_size","start_cursor"])if(url.searchParams.has(k))q.set(k,url.searchParams.get(k));
  let r;try{r=await fetch(`${env.NOTION_BASE||"https://api.notion.com"}/v1/${path}${q.size?"?"+q:""}`,{method:req.method,body,headers:{authorization:"Bearer "+token,"notion-version":"2022-06-28",...(body?{"content-type":"application/json"}:{})}})}catch{return out(502,'{"message":"노션에 연결하지 못함"}')}
  const ra=r.headers.get("retry-after");
  return out(r.status,r.body,ra?{"retry-after":ra}:{})}};
