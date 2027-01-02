import test from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtempSync,rmSync,utimesSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {promisify} from "node:util";
import {clone,example,key,parcel,root,site} from "./help.mjs";
import {publicSeason} from "../src/public-season.mjs";
import {maxBytes} from "../src/check.mjs";
import {hasApp} from "../scripts/sync-rules.mjs";

const {server,get,send,put,publishExample,db}=site();
const app=name=>import(new URL("../../clonemaker/app/ui/"+name,import.meta.url));
const needsApp={skip:!hasApp() && "only inside the Front Office repository"};

test("an empty website says so",async()=>{
  assert.deepEqual((await get("")).body.seasons,[]);
  assert.equal((await get("/current")).status,404);
});

test("publishing puts every page on the website",async()=>{
  const s=await publishExample();
  const {body}=await get("/current");
  assert.equal(body.season.id,s.id);
  assert.equal(body.version,1);
  assert.equal(body.clubs.length,6);
  assert.equal(body.players.length,60);
  for (const c of s.clubs) {
    const {body:page}=await get("/"+s.id+"/clubs/"+c.id);
    assert.equal(page.club.name,c.name);
    assert.deepEqual(page.lineup.map(r=>r.battingOrder),[0,1,2,3,4,5,6,7,8]);
    assert.deepEqual(page.lineup.map(r=>r.fieldingPos).sort(),[0,1,2,3,4,5,6,7,8]);
  }
  for (const p of s.players) assert.equal((await get("/"+s.id+"/players/"+p.id)).body.player.name,p.name);
  // The second visit takes the stored answer and must be the same.
  assert.equal((await get("/"+s.id)).text,(await get("/"+s.id)).text);
  assert.deepEqual((await get("/"+s.id+"/data")).body,JSON.parse(JSON.stringify(s)));
});

test("nobody can write without the key",async()=>{
  const s=publicSeason(example());
  for (const token of [null,"","wrong",key+"x",key.slice(0,-1),key.toUpperCase()]) {
    assert.equal((await put(parcel(s),{token})).body.error.code,"wrong-key");
    assert.equal((await send(s.id,undefined,{method:"DELETE",token})).status,401);
  }
  assert.equal((await get("/current")).status,404);
  for (const method of ["POST","PATCH"]) assert.equal((await send(s.id,"{}",{method})).status,405);
});

test("standings and totals are the app's own",needsApp,async()=>{
  const book=example();
  await publishExample();
  const {body}=await get("/current");
  const {seriesStandings}=await app("season-series.mjs"), {totals}=await app("league-book.mjs");
  assert.deepEqual(body.standings.rows.map(r=>[r.club,r.rank,r.tied,r.wins,r.losses,r.runs,r.allowed,r.differential,r.headToHead]),
    seriesStandings(book).map(r=>[r.team.teamId,r.rank,r.tied,r.wins,r.losses,r.scored,r.allowed,r.differential,r.headToHead]));
  const want=totals(book), pick=r=>[r.id,r.games,r.ab,r.hits,r.hr,r.rbi,r.walks,r.outs,r.strikeouts];
  assert.ok(want.length>50);
  assert.deepEqual(body.players.slice(0,want.length).map(pick),want.map(pick));
  for (const t of book.teams) {
    const {body:page}=await get("/"+book.id+"/clubs/"+t.league.teamId);
    const rows=[...page.lineup,page.bench,...page.former].filter(p=>p.stats.games).map(p=>pick({id:p.id,...p.stats})).sort();
    assert.deepEqual(rows,totals(book,t.league.teamId).map(pick).sort());
  }
});

test("a season without series uses the app's simple table",needsApp,async()=>{
  const {enroll}=await app("league.mjs"), {createSeason,saveClub,schedule,standings,validateBook}=await app("league-book.mjs");
  const team=code=>enroll({player:code,rows:Array.from({length:9},(_,pos)=>({source:2,pos,captain:pos===0,star:false}))},
    {displayName:"Club "+code,abbreviation:code,uniformId:"standard",primaryColor:"#112233",secondaryColor:"#ddeeff"});
  const [a,b]=[team("AAA"),team("BBB")];
  let book=saveClub(saveClub(createSeason("Friendly"),a),b);
  for (let i=0;i<4;i++) book=schedule(book,a.league.teamId,b.league.teamId,"Round "+(i+1));
  const score=[[5,2],[3,3],[1,8]];
  book=validateBook({...book,games:book.games.map((g,i)=>i>2 ? g : {...g,result:{stock:true,rehearsal:false,gameId:"a"+i,
    away:score[i][0],home:score[i][1],lines:[a,b].flatMap(t=>t.rows.map(r=>({teamId:t.league.teamId,id:r.playerId,name:"DK",number:"",
      ab:4,hits:1,hr:0,rbi:0,walks:0,outs:0,strikeouts:0})))}})});
  const r=await put(parcel(publicSeason(book)));
  assert.equal(r.status,201,JSON.stringify(r.body));
  const {rule,rows}=(await get("/current")).body.standings;
  assert.equal(rule,"simple");
  assert.deepEqual(rows.map(x=>[x.club,x.wins,x.losses,x.ties,x.runs,x.allowed]),
    standings(book).map(x=>[x.team.teamId,x.wins,x.losses,x.ties,x.scored,x.allowed]));
  assert.equal(rows[0].ties,1);
});

test("practice games never count",async()=>{
  const book=example(), practice=book.games.find(g=>g.result?.rehearsal);
  await publishExample();
  const before=(await get("/current")).body;
  assert.equal(before.games.find(g=>g.id===practice.id).result,undefined);
  const starter=practice.result.lines[0].id;
  assert.ok((await get("/"+book.id+"/players/"+starter)).body.log.every(row=>row.game!==practice.id));
  delete practice.result;
  await put(parcel(publicSeason(book),{replaces:1}));
  const after=(await get("/current")).body;
  assert.deepEqual([after.standings,after.players,after.games],[before.standings,before.players,before.games]);
});

test("a traded player keeps the history of both clubs",async()=>{
  const s=await publishExample();
  const move=s.trades[0][0], id=s.players[move.player].id;
  const {body}=await get("/"+s.id+"/players/"+id);
  assert.equal(body.player.club,move.to);
  assert.deepEqual(body.byClub.map(r=>r.club),[move.from,move.to]);
  assert.equal(body.byClub[0].games+body.byClub[1].games,body.totals.games);
  assert.equal(body.byClub[0].hits+body.byClub[1].hits,body.totals.hits);
  assert.ok(body.log.some(r=>r.club===move.from) && body.log.some(r=>r.club===move.to));
  const old=(await get("/"+s.id+"/clubs/"+move.from)).body, now=(await get("/"+s.id+"/clubs/"+move.to)).body;
  assert.equal(old.former.find(p=>p.id===id).stats.games,body.byClub[0].games);
  assert.equal([...now.lineup,now.bench].find(p=>p.id===id).stats.games,body.byClub[1].games);
});

test("three copies of one character are three people",async()=>{
  const s=await publishExample();
  const dks=(await get("/current")).body.players.filter(p=>p.charName==="DK");
  assert.ok(dks.length>=3);
  assert.equal(new Set(dks.map(p=>p.id)).size,dks.length);
  const logs=await Promise.all(dks.map(async p=>(await get("/"+s.id+"/players/"+p.id)).body));
  for (const [i,page] of logs.entries()) assert.equal(page.totals.hits,dks[i].hits);
});

test("a new publish replaces everything and counts up",async()=>{
  const s=await publishExample();
  await get("/"+s.id);
  const next=clone(s);
  next.clubs[0].name="New Name";
  const r=await put(parcel(next,{replaces:1}));
  assert.deepEqual([r.status,r.body.version],[200,2]);
  const {body}=await get("/"+s.id);
  assert.equal(body.version,2);
  assert.equal(body.clubs[0].name,"New Name");
});

test("an older copy is refused, and says why",async()=>{
  const s=await publishExample();
  const wrongVersion=await put(parcel(s));
  assert.equal(wrongVersion.body.error.code,"version-changed");

  const old=clone(s);
  for (const g of old.games.filter(g=>g.result).slice(-2)) delete g.result;
  const r=await put(parcel(old,{replaces:1}));
  assert.deepEqual([r.status,r.body.error.code],[409,"older-copy"]);
  assert.match(r.body.error.message,/2 results/);

  const noTrade=clone(s);
  noTrade.trades=[];
  assert.match((await put(parcel(noTrade,{replaces:1}))).body.error.message,/1 of the trades/);

  const sameButEarlier=parcel(s,{replaces:1});
  sameButEarlier.savedAt-=1000;
  assert.equal((await put(sameButEarlier)).body.error.code,"older-copy");
  assert.equal((await get("/"+s.id)).body.version,1);

  // On purpose it works, but never past somebody else's publish.
  assert.equal((await put(parcel(old,{replaces:0,allowOlder:true}))).body.error.code,"version-changed");
  assert.equal((await put(parcel(old,{replaces:1,allowOlder:true}))).status,200);
});

test("of many publishes at once exactly one wins",async()=>{
  const s=await publishExample();
  const all=await Promise.all(Array.from({length:8},(_,i)=>{
    const mine=clone(s);
    mine.name="Copy "+i;
    return put(parcel(mine,{replaces:1}));
  }));
  assert.deepEqual(all.map(r=>r.status).sort(),[200,409,409,409,409,409,409,409]);
  const {body}=await get("/"+s.id), winner=all.findIndex(r=>r.status===200);
  assert.equal(body.version,2);
  assert.equal(body.season.name,"Copy "+winner);
  assert.equal((await get("/"+s.id+"/data")).body.name,"Copy "+winner);
});

test("a publish that breaks halfway changes nothing",async()=>{
  const s=await publishExample(), DB=await db();
  // The last step of the publish fails.
  await DB.prepare("CREATE TRIGGER broken BEFORE INSERT ON pages WHEN NEW.path = 'data' BEGIN SELECT RAISE(ABORT, 'disk full'); END").run();
  const next=clone(s);
  next.name="Half done";
  const r=await put(parcel(next,{replaces:1}));
  assert.equal(r.status,503);
  assert.ok(!JSON.stringify(r.body).includes("disk full"));
  await DB.prepare("DROP TRIGGER broken").run();
  const {body}=await get("/"+s.id);
  assert.deepEqual([body.version,body.season.name],[1,s.name]);
  assert.equal((await put(parcel(next,{replaces:1}))).status,200);
});

test("too large and malformed input is refused",async()=>{
  const s=publicSeason(example());
  assert.equal((await send(s.id,"x".repeat(maxBytes+1))).body.error.code,"too-large");
  // Sent in pieces, so no header tells the size.
  let left=40;
  const pieces=new ReadableStream({async pull(c) {
    await new Promise(done=>setImmediate(done));
    if (left--) c.enqueue(new Uint8Array(65536).fill(32)); else c.close();
  }});
  const r=await server.fetch("/api/v1/seasons/"+s.id,{method:"PUT",body:pieces,duplex:"half",
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+key}});
  assert.equal(r.status,413);
  for (const body of ["","{","null","[]","3",'"x"','{"format":"mssb-league-publish-v1"}','\u0000',"[".repeat(50000)]) {
    const {status}=await send(s.id,body);
    assert.ok([400,422].includes(status),body.slice(0,20)+" gave "+status);
  }
  assert.equal((await send(s.id,new TextDecoder("latin1").decode(new Uint8Array([0x7b,0xff])))).status,400);
  assert.equal((await put(parcel(s),{headers:{"Content-Type":"text/plain"}})).status,415);
  assert.equal((await send(s.clubs[0].id,parcel(s))).status,422);
  assert.equal((await send(s.id,example())).status,422);
  assert.equal((await put(parcel(s,{savedAt:Date.now()+3*86_400_000}))).status,422);
  for (const path of ["/","/x","/../x","/"+s.id+"'--","/"+s.id+"/clubs/%27%20OR%201=1","/current/players/"+s.id+"/more"])
    assert.equal((await get(path)).status,404,path);
  assert.equal((await get("/current")).status,404);
});

test("scripts and SQL in names stay text",async()=>{
  const s=publicSeason(example());
  const nasty="</script><img src=x onerror=alert(1)>";
  s.name="'); DROP TABLE seasons;--";
  s.clubs[0].name=nasty;
  s.players[0].name='"><svg onload=alert(1)>';
  assert.equal((await put(parcel(s))).status,201);
  const r=await get("/current");
  assert.equal(r.body.season.name,s.name);
  assert.equal(r.body.clubs[0].name,nasty);
  assert.match(r.headers.get("Content-Type"),/^application\/json/);
  assert.equal(r.headers.get("X-Content-Type-Options"),"nosniff");
  const page=await server.fetch("/");
  assert.match(page.headers.get("Content-Security-Policy"),/script-src 'self';/);
  assert.match(page.headers.get("X-Robots-Tag"),/noindex/);
  assert.ok(!(await page.text()).includes("onerror"));
});

test("reading works from other websites and with ETag",async()=>{
  const s=await publishExample();
  const first=await get("/"+s.id,{Origin:"https://elsewhere.example"});
  assert.equal(first.headers.get("Access-Control-Allow-Origin"),"*");
  const etag=first.headers.get("ETag");
  const again=await get("/"+s.id,{"If-None-Match":"W/"+etag});
  assert.deepEqual([again.status,again.text],[304,""]);
  await put(parcel(s,{replaces:1}));
  assert.equal((await get("/"+s.id,{"If-None-Match":etag})).status,200);
  const list=await get("");
  assert.equal((await get("",{"If-None-Match":list.headers.get("ETag")})).status,304);
  const preflight=await server.fetch("/api/v1/seasons/"+s.id,{method:"OPTIONS"});
  assert.ok(!/PUT|DELETE|Authorization/i.test(JSON.stringify([...preflight.headers])));
  const head=await server.fetch("/api/v1/seasons/"+s.id,{method:"HEAD"});
  assert.deepEqual([head.status,await head.text()],[200,""]);
});

test("the manifest leads to roster files that Front Office accepts",async()=>{
  const s=await publishExample();
  const {body}=await get("/"+s.id+"/manifest");
  assert.equal(body.format,"mssb-league-manifest-v1");
  assert.deepEqual(body.season,{id:s.id,name:s.name});
  assert.deepEqual(body.rio,{version:"2.3.2",tag_set_id:41});
  assert.deepEqual(body.uniforms,[]);
  assert.ok(Date.parse(body.publishedAt)>0);
  for (const c of body.clubs) {
    assert.equal(c.rio,null);
    const roster=(await get("/"+s.id+"/"+c.roster)).body;
    assert.equal(roster["Roster Format"],1);
    assert.equal(roster.Players.length,9);
    if (!hasApp()) continue;
    const {rioRoster,readRioRoster}=await app("season-rio.mjs");
    assert.deepEqual(roster,rioRoster(example(),c.id));
    assert.deepEqual(readRioRoster(example(),roster).changes,[]);
  }
});

test("Rio's own numbers show up once they exist",async()=>{
  const s=publicSeason(example());
  s.clubs[0].rio={team_id:7};
  s.players[0].rio={league_character_id:9,char_id:s.players[0].charId,copy_num:2};
  await put(parcel(s));
  const {body}=await get("/current");
  assert.deepEqual(body.clubs.map(c=>c.rio),[{team_id:7},null,null,null,null,null]);
  assert.equal(body.players.find(p=>p.id===s.players[0].id).rio.copy_num,2);
});

test("the newest season is the front page, and deleting removes everything",async()=>{
  const s=await publishExample();
  const second=clone(s);
  second.id="43e4590f-a1a2-4848-8b42-b37d1072d947";
  second.name="Season 2";
  await new Promise(done=>setTimeout(done,5));
  await put(parcel(second));
  await put(parcel(s,{replaces:1}));
  assert.equal((await get("/current")).body.season.name,"Season 2");
  assert.equal((await get("")).body.seasons.length,2);
  assert.equal((await send(second.id,undefined,{method:"DELETE"})).status,200);
  assert.equal((await get("/"+second.id)).status,404);
  assert.equal((await get("/current")).body.season.id,s.id);
  await send(s.id,undefined,{method:"DELETE"});
  for (const name of ["seasons","pages","publishes"])
    assert.equal((await (await db()).prepare("SELECT count(*) AS n FROM "+name).first()).n,0);
});

test("the publish tool does the whole job",async()=>{
  const {url}=await server.listen(), dir=mkdtempSync(join(tmpdir(),"league-host-"));
  const run=(args,env={LEAGUE_PUBLISH_KEY:key})=>promisify(execFile)(process.execPath,[root+"publish.mjs",...args],
    {env:{PATH:process.env.PATH,...env}}).then(r=>({code:0,...r}),e=>e);
  try {
    const file=join(dir,"season.json"), book=example();
    writeFileSync(file,JSON.stringify(book));
    const first=await run([file,"--url",url.href]);
    assert.match(first.stdout,/Rio usernames are left out[^]*Published as version 1/,first.stderr);
    assert.match((await run([file,"--url",url.href])).stdout,/version 2/);
    // An old backup from a folder.
    delete book.games.findLast(g=>g.result && !g.result.rehearsal).result;
    const old=join(dir,"old.json");
    writeFileSync(old,JSON.stringify(book));
    utimesSync(old,new Date(),new Date());
    const refused=await run([old,"--url",url.href]);
    assert.equal(refused.code,1);
    assert.match(refused.stderr,/old backup.*--allow-older/);
    assert.match((await run([old,"--url",url.href,"--allow-older"])).stdout,/version 3/);
    assert.match((await run([file,"--url",url.href],{})).stderr,/LEAGUE_PUBLISH_KEY/);
    assert.match((await run([file,"--url",url.href],{LEAGUE_PUBLISH_KEY:"x".repeat(30)})).stderr,/missing or wrong/);
    assert.match((await run([file,"--url","http://league.example"])).stderr,/https/);
    assert.match((await run(["--delete",book.id,"--url",url.href])).stdout,/Deleted/);
    assert.equal((await get("/current")).status,404);
  } finally {
    rmSync(dir,{recursive:true});
  }
});
