// The whole server. Pages are plain files in public/. Everything under /api/ comes through here.
import {Refused,checkPublish,maxBytes} from "./check.mjs";
import {buildPage,progress} from "./pages.mjs";

const apiFormat="mssb-league-api-v1";
const base="/api/v1/seasons";
const maxSeasons=30;
const id="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const readRoute=new RegExp("^"+base+"/(current|"+id+")(?:/((?:clubs|players)/"+id+"|rosters/"+id+"\\.json|manifest|data))?$");
const writeRoute=new RegExp("^"+base+"/("+id+")$");

const common={
  "Content-Type":"application/json; charset=utf-8",
  "X-Content-Type-Options":"nosniff",
  "X-Robots-Tag":"noindex, nofollow",
  "Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'",
  "Strict-Transport-Security":"max-age=31536000"
};
// Anyone may read from any page. Writing is not offered to other websites.
const open={"Access-Control-Allow-Origin":"*","Access-Control-Expose-Headers":"ETag"};

const reply=(status,body,headers={})=>new Response(body===null ? null : JSON.stringify(body),{status,headers:{...common,...headers}});
const problem=(status,code,message,more={},headers={})=>reply(status,{format:apiFormat,error:{code,message,...more}},headers);

const digest=text=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
async function keyProblem(request,env) {
  const key=env.PUBLISH_KEY;
  // Short keys can be guessed. This also refuses the example value from .dev.vars.example.
  if (typeof key!=="string" || key.length<24)
    return problem(503,"no-key","This website has no publish key yet, or it is shorter than 24 characters. Set PUBLISH_KEY in Cloudflare.");
  const sent=/^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";
  // Both digests have the same length, so the comparison takes the same time for every wrong key.
  const [a,b]=await Promise.all([digest(sent),digest(key)]);
  return crypto.subtle.timingSafeEqual(a,b) ? null :
    problem(401,"wrong-key","The publish key is missing or wrong.",{},{"WWW-Authenticate":"Bearer"});
}

/** Reads the body and stops as soon as it is too long, whatever the headers say. */
async function readBody(request) {
  if (Number(request.headers.get("Content-Length"))>maxBytes || !request.body) return request.body ? null : "";
  const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});
  let text="",size=0;
  const reader=request.body.getReader();
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return text+decoder.decode();
    size+=value.byteLength;
    if (size>maxBytes) {
      await reader.cancel();
      return null;
    }
    text+=decoder.decode(value,{stream:true});
  }
}

const tag=(version,time)=>"\"v"+version+"-"+time.toString(36)+"\"";
const sameTag=(request,etag)=>(request.headers.get("If-None-Match") ?? "").split(",")
  .some(t=>t.trim()==="*" || t.trim().replace(/^W\//,"")===etag);

function send(request,body,etag) {
  const headers={...common,...open,ETag:etag,"Cache-Control":"public, no-cache"};
  if (sameTag(request,etag)) {
    delete headers["Content-Type"];
    return new Response(null,{status:304,headers});
  }
  return new Response(request.method==="HEAD" ? null : body,{headers});
}

async function listSeasons(request,env) {
  const {results}=await env.DB.prepare(
    "SELECT id, name, version, published_at FROM seasons ORDER BY first_published_at DESC, id").all();
  const seasons=results.map(r=>({id:r.id,name:r.name,version:r.version,publishedAt:new Date(r.published_at).toISOString()}));
  const body=JSON.stringify({format:apiFormat,seasons});
  const hash=[...new Uint8Array(await digest(body))].slice(0,12).map(b=>b.toString(16).padStart(2,"0")).join("");
  return send(request,body,"\""+hash+"\"");
}

async function readPage(request,env,ctx,season,path) {
  const which=season==="current"
    ? "SELECT id FROM seasons ORDER BY first_published_at DESC, id LIMIT 1" : "SELECT ?2";
  const query=env.DB.prepare("SELECT s.id, s.name, s.version, s.published_at, p.json, "+
    "CASE WHEN p.json IS NULL THEN (SELECT json FROM pages WHERE season_id = s.id AND path = 'data') END AS source "+
    "FROM seasons s LEFT JOIN pages p ON p.season_id = s.id AND p.path = ?1 WHERE s.id = ("+which+")");
  const row=await (season==="current" ? query.bind(path) : query.bind(path,season)).first();
  let json=row?.json;
  if (row && !json) {
    // The first visit after a publish works the answer out and keeps it. Doing all of them at once while
    // publishing would take more computing time than Cloudflare's free plan allows for one request.
    const page=buildPage(JSON.parse(row.source),path);
    json=page && JSON.stringify(page);
    // Kept only if nobody has published in the meantime.
    if (page) ctx.waitUntil(env.DB.prepare("INSERT INTO pages (season_id, path, json) SELECT ?1, ?2, ?3 "+
      "WHERE EXISTS (SELECT 1 FROM seasons WHERE id = ?1 AND version = ?4 AND published_at = ?5) ON CONFLICT DO NOTHING")
      .bind(row.id,path,json,row.version,row.published_at).run()
      .catch(e=>console.error(JSON.stringify({message:"could not keep an answer",path,error:String(e)}))));
  }
  if (!json) return problem(404,"not-found",season==="current" ? "No season is published yet." : "This is not on the website.",{},open);
  const etag=tag(row.version,row.published_at);
  // The Rio roster file and the full copy have their own formats. They are sent as they are.
  if (path==="data" || path.startsWith("rosters/")) return send(request,json,etag);
  const head=JSON.stringify({format:path==="manifest" ? "mssb-league-manifest-v1" : apiFormat,
    season:{id:row.id,name:row.name},version:row.version,publishedAt:new Date(row.published_at).toISOString()});
  return send(request,head.slice(0,-1)+","+json.slice(1),etag);
}

async function publish(request,env,season) {
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") ?? ""))
    return problem(415,"not-json","Send the season as application/json.");
  const now=Date.now();
  let doc;
  try {
    const text=await readBody(request);
    if (text===null) return problem(413,"too-large","The season is larger than "+maxBytes+" bytes.");
    doc=JSON.parse(text);
  } catch {
    return problem(400,"not-json","The file is not valid JSON.");
  }
  try {
    checkPublish(doc,now);
    if (doc.season.id!==season) throw new Refused("Publish: the season ID does not fit the address.");
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    return problem(422,"refused",e.message);
  }

  const live=await env.DB.prepare("SELECT version, saved_at, progress FROM seasons WHERE id = ?")
    .bind(season).first();
  const version=live?.version ?? 0;
  const changed=()=>problem(409,"version-changed","Somebody published this season in the meantime. Look at the website first, then publish again.");
  if (doc.replaces!==version) return changed();
  const next=progress(doc.season);
  if (live && !doc.allowOlder) {
    const had=JSON.parse(live.progress), has=new Set(next.results);
    const lost=had.results.filter(game=>!has.has(game)).length;
    const reasons=[
      ...(lost ? [lost+(lost===1 ? " result that is" : " results that are")+" on the website now"] : []),
      ...(next.trades<had.trades ? [(had.trades-next.trades)+" of the trades on the website"] : [])
    ];
    if (reasons.length) return problem(409,"older-copy","This copy is missing "+reasons.join(" and ")+". It looks like an old backup.");
    if (doc.savedAt<live.saved_at) return problem(409,"older-copy","This copy was saved before the one on the website.");
  }
  if (!live) {
    const {total}=await env.DB.prepare("SELECT count(*) AS total FROM seasons").first();
    if (total>=maxSeasons) return problem(409,"too-many","This website holds "+maxSeasons+" seasons. Delete an old one first.");
  }

  // One transaction. If two publishes race for the same version, the second breaks the key of "publishes",
  // and D1 takes back everything it did.
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO publishes (season_id, version, published_at, results) VALUES (?, ?, ?, ?)")
        .bind(season,version+1,now,next.results.length),
      env.DB.prepare("INSERT INTO seasons (id, name, version, published_at, first_published_at, saved_at, progress) "+
        "VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6) ON CONFLICT (id) DO UPDATE SET name = ?2, version = ?3, published_at = ?4, saved_at = ?5, progress = ?6")
        .bind(season,doc.season.name,version+1,now,doc.savedAt,JSON.stringify(next)),
      env.DB.prepare("DELETE FROM pages WHERE season_id = ?").bind(season),
      env.DB.prepare("INSERT INTO pages (season_id, path, json) VALUES (?, 'data', ?)").bind(season,JSON.stringify(doc.season))
    ]);
  } catch (e) {
    if (String(e?.message).includes("UNIQUE constraint failed: publishes")) return changed();
    throw e;
  }
  return reply(version ? 200 : 201,{format:apiFormat,season:{id:season,name:doc.season.name},
    version:version+1,publishedAt:new Date(now).toISOString(),results:next.results.length});
}

async function remove(env,season) {
  const [gone]=await env.DB.batch(["seasons","pages","publishes"].map(name=>
    env.DB.prepare("DELETE FROM "+name+" WHERE "+(name==="seasons" ? "id" : "season_id")+" = ?").bind(season)));
  return gone.meta.changes ? reply(200,{format:apiFormat,deleted:season}) : problem(404,"not-found","This season is not on the website.");
}

async function route(request,env,ctx) {
  const {pathname}=new URL(request.url), {method}=request;
  const write=writeRoute.exec(pathname);
  if (method==="PUT" || method==="DELETE") {
    const refused=await keyProblem(request,env);
    if (refused) return refused;
    if (!write) return problem(404,"not-found","This address takes no season.");
    return method==="PUT" ? publish(request,env,write[1]) : remove(env,write[1]);
  }
  if (method==="OPTIONS") return new Response(null,{status:204,headers:{...open,
    "Access-Control-Allow-Methods":"GET, HEAD","Access-Control-Allow-Headers":"If-None-Match","Access-Control-Max-Age":"86400"}});
  if (method!=="GET" && method!=="HEAD") return problem(405,"wrong-method","This address is for reading.",{},{Allow:"GET, HEAD, OPTIONS, PUT, DELETE"});
  if (pathname===base) return listSeasons(request,env);
  const read=readRoute.exec(pathname);
  return read ? readPage(request,env,ctx,read[1],read[2] ?? "") : problem(404,"not-found","There is nothing at this address.",{},open);
}

export default {
  async fetch(request,env,ctx) {
    try {
      return await route(request,env,ctx);
    } catch (e) {
      console.error(JSON.stringify({message:"request failed",method:request.method,path:new URL(request.url).pathname,error:String(e?.stack ?? e)}));
      return problem(503,"try-again","The website could not reach its database. Nothing was changed. Try again later.",{},open);
    }
  }
};
