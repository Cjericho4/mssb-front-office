import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gamesToPlay,leagueShelf,parseLink,seasonLink} from "../ui/joined-league.mjs";
import {readAnswer} from "../ui/league-answers.mjs";
import {exampleSeason,leagueSite,memoryStore,siteUrl,swapPlayers} from "./league-site-fixture.mjs";

const clone=x=>structuredClone(x);
const season=exampleSeason(), [own,rival]=season.clubs.map(c=>c.id);
const nameOf=id=>season.clubs.find(c=>c.id===id).name;
const link=seasonLink(siteUrl,season.id);

function setup(...seasons) {
  const site=leagueSite(...(seasons.length ? seasons : [season])), store=memoryStore(), clock={now:1_800_000_000_000};
  return {site,store,clock,shelf:leagueShelf({read:q=>site.read(q),store,now:()=>clock.now})};
}
/** Joins with the first club, publishes another copy and refreshes. */
async function after(change,clubId=own) {
  const s=setup();
  await s.shelf.join(link,clubId);
  const next=clone(season);
  s.site.publish(change(next) ?? next);
  s.clock.now+=60_000;
  return {...s,league:await s.shelf.refresh(season.id)};
}

test("every form of a league link leads to the right place",()=>{
  const a="11111111-2222-4333-8444-555555555555", b="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", site="https://cup.example.dev";
  for (const [text,want] of [
    ["https://cup.example.dev",{site}],
    ["cup.example.dev",{site}],
    ["  CUP.example.dev/ \n",{site}],
    ["http://cup.example.dev/",{site}],
    ["https://cup.example.dev/#standings",{site}],
    ["https://cup.example.dev/?utm_source=x",{site}],
    ["https://cup.example.dev/?next=https://evil.example",{site}],
    ["cup.example.dev/s/"+a,{site,season:a}],
    ["https://cup.example.dev/s/"+a+"/",{site,season:a}],
    ["https://cup.example.dev/s/"+a+"/club/"+b,{site,season:a,club:b}],
    ["https://cup.example.dev/s/"+a.toUpperCase()+"/club/"+b.toUpperCase()+"/#roster",{site,season:a,club:b}],
    ["cup.example.dev/s/"+a+"/player/"+b,{site,season:a,player:b}],
    ["Join here: https://cup.example.dev/s/"+a+".",{site,season:a}],
    ["<https://cup.example.dev/s/"+a+">",{site,season:a}],
    ["[our league](https://cup.example.dev)",{site}],
    ["https://cup.example.dev/api/v1/seasons/"+a+"/manifest",{site,season:a}],
    ["https://cup.example.dev/api/v1/seasons/current",{site}],
    ["https://cup.example.dev/api/v1/seasons/"+a+"/rosters/"+b+".json",{site,season:a,club:b}],
    ["cup.example.dev:8443/s/"+a,{site:"https://cup.example.dev:8443",season:a}],
    ["localhost:8787/s/"+a,{site:"http://localhost:8787",season:a}],
    ["http://127.0.0.1:8787",{site:"http://127.0.0.1:8787"}]
  ]) assert.deepEqual(parseLink(text),want,text);
});

test("other links are refused before anything is asked",()=>{
  for (const text of ["","   ","league","my league","javascript:alert(1)","file:///etc/passwd","ftp://cup.example.dev","data:text/html,x",
    "https://user@cup.example.dev","https://cup.example.dev@evil.example","https://user:pw@cup.example.dev","mailto:a@b.example","//","https://",
    "https://a&b.example","x".repeat(9000)]) assert.throws(()=>parseLink(text),/Paste the whole address/,text);
  for (const path of ["/about","/s/current","/s/123","/s/../../x/y","/api/v1/other"])
    assert.throws(()=>parseLink("https://cup.example.dev"+path),/not part of a league website/,path);
});

test("a link names the club, or a player's club, or none",async()=>{
  const {shelf}=setup(), player=season.players[season.clubs[2].lineup[0].player].id;
  assert.equal((await shelf.lookUp(siteUrl)).clubId,null);
  assert.equal((await shelf.lookUp(link+"/club/"+rival)).clubId,rival);
  assert.equal((await shelf.lookUp(link+"/player/"+player)).clubId,season.clubs[2].id);
  assert.equal((await shelf.lookUp(link+"/club/"+season.id)).clubId,null);
});

test("joining keeps everything that the other screens need, and works offline afterwards",async()=>{
  const {site,store,shelf,clock}=setup();
  const league=await shelf.join(siteUrl,own);
  assert.equal(league.id,season.id);
  assert.equal(league.site,siteUrl);
  assert.equal(league.clubId,own);
  assert.equal(league.fetchedAt,clock.now);
  assert.equal(league.stale,false);
  assert.equal(league.manifest.format,"mssb-league-manifest-v1");
  assert.deepEqual(league.manifest.rio,season.rio);
  assert.equal(league.season.clubs.length,6);
  const next=gamesToPlay(league.season,own)[0], opponent=next.away===own ? next.home : next.away;
  for (const id of [own,opponent]) {
    assert.equal(league.clubs[id].club.id,id);
    assert.equal(league.rosters[id].Players.length,9);
  }
  // The roster file is the one of the website, field by field.
  const {body}=await site.read({page:{kind:"roster",season:season.id,club:own}});
  assert.deepEqual(league.rosters[own],JSON.parse(body));

  site.down="The website cannot be reached.";
  const later=leagueShelf({read:q=>site.read(q),store,now:()=>clock.now});
  site.asked.length=0;
  assert.deepEqual(await later.list(),[league]);
  assert.deepEqual(site.asked,[]);
  const stale=await later.refresh(season.id);
  assert.equal(stale.stale,true);
  assert.equal(stale.problem,"The website cannot be reached.");
  assert.deepEqual(stale.clubs,league.clubs);
  assert.equal(stale.fetchedAt,league.fetchedAt);
  site.down=null;
  const back=await later.refresh(season.id);
  assert.equal(back.stale,false);
  assert.equal(back.problem,null);
});

test("an unchanged league costs two small questions",async()=>{
  const {site,shelf,clock}=setup();
  const first=await shelf.join(link,own);
  site.asked.length=0;
  clock.now+=5000;
  const next=await shelf.refresh(season.id);
  assert.deepEqual(site.asked.sort(),["season","seasons"]);
  assert.equal(next.fetchedAt,clock.now);
  assert.equal(next.news,null);
  assert.deepEqual(next.season,first.season);
});

test("the app and the website keep the link to one season",async()=>{
  const second={...clone(season),id:"99999999-2222-4333-8444-555555555555",name:"Sample League · Season 2"};
  const {site,shelf}=setup();
  await shelf.join(siteUrl,own);
  site.publish(second);
  const league=await shelf.refresh(season.id);
  assert.equal(league.id,season.id);
  assert.equal(league.season.season.name,season.name);
  assert.deepEqual(league.newer,{id:second.id,name:second.name});
  assert.equal((await shelf.lookUp(siteUrl)).id,second.id);
  assert.equal((await shelf.lookUp(link)).newer.id,second.id);
  await shelf.join(seasonLink(siteUrl,league.newer.id),own);
  assert.deepEqual((await shelf.list()).map(l=>l.id),[season.id,second.id]);
  assert.equal((await shelf.list())[1].newer,null);
});

test("two leagues stay apart, and leaving removes only one",async()=>{
  const other={...clone(season),id:"88888888-2222-4333-8444-555555555555",name:"Other Cup"};
  const sites={[siteUrl]:leagueSite(season),"https://other.example":leagueSite(other)}, store=memoryStore();
  const shelf=leagueShelf({store,read:q=>sites[q.site].read(q)});
  await shelf.join(siteUrl,own);
  await shelf.join("other.example",rival);
  sites[siteUrl].publish(swapPlayers(season,[own,0],[rival,0]));
  await shelf.refresh(season.id);
  const [a,b]=await shelf.list();
  assert.deepEqual([a.clubId,b.clubId],[own,rival]);
  assert.ok(a.news);
  assert.equal(b.news,null);
  await shelf.leave(season.id);
  assert.deepEqual((await shelf.list()).map(l=>l.id),[other.id]);
  assert.equal(await shelf.refresh(season.id),undefined);
});

test("another website cannot replace a league with the same season ID",async()=>{
  const sites={[siteUrl]:leagueSite(season),"https://evil.example":leagueSite({...clone(season),name:"Fake"})}, store=memoryStore();
  const shelf=leagueShelf({store,read:q=>sites[q.site].read(q)});
  await shelf.join(siteUrl,own);
  await assert.rejects(shelf.join("https://evil.example",own),/already joined this season at https:\/\/sample-league\.example/);
  assert.equal((await shelf.list())[0].season.season.name,season.name);
  // The same website again is how a player changes the club.
  assert.equal((await shelf.join(siteUrl,rival)).clubId,rival);
  assert.equal((await shelf.list()).length,1);
});

test("an update that ends after leaving brings nothing back",async()=>{
  const {site,store}=setup();
  const wait=Promise.withResolvers();
  let slow=false;
  const shelf=leagueShelf({store,read:async q=>{ if (slow) await wait.promise; return site.read(q); }});
  await shelf.join(link,own);
  slow=true;
  const update=shelf.refresh(season.id);
  await shelf.leave(season.id);
  wait.resolve();
  assert.equal(await update,undefined);
  assert.deepEqual(await shelf.list(),[]);
});

test("a publish in the middle of an update is read again as a whole",async()=>{
  const s=setup(), next=swapPlayers(season,[own,0],[rival,0]);
  let left=1;
  const shelf=leagueShelf({store:s.store,read:async q=>{
    const answer=await s.site.read(q);
    if (q.page.kind==="season" && left-->0) s.site.publish(next);
    return answer;
  }});
  const league=await shelf.join(link,own);
  assert.equal(league.season.version,2);
  assert.equal(league.clubs[own].version,2);
  // A website that never comes to rest does not keep the app busy forever.
  s.site.change=(page,doc)=>page.kind==="club" ? {...doc,version:77} : doc;
  await assert.rejects(shelf.join(link,own),/being updated right now/);
  // The roster file has no version. It is compared with the club's page.
  s.site.change=(page,doc)=>{ if (page.kind==="roster") doc.Players.reverse(); return doc; };
  await assert.rejects(shelf.join(link,own),/being updated right now/);
});

test("the season or the club can disappear",async()=>{
  const s=setup();
  await s.shelf.join(link,own);
  s.site.remove(season.id);
  const gone=await s.shelf.refresh(season.id);
  assert.equal(gone.stale,true);
  assert.match(gone.problem,/not on the website any more/);
  assert.equal(gone.season.clubs.length,6);
  await assert.rejects(s.shelf.join(link,own),/not on the website any more/);
  await assert.rejects(s.shelf.join(siteUrl,own),/No season is on this website yet/);
  const {shelf}=setup();
  await assert.rejects(shelf.join(link,season.id),/not in this season any more/);
});

test("a wrong, broken or newer website is refused with plain words",async()=>{
  const {site,shelf}=setup();
  const join=change=>{ site.change=change; return shelf.join(link,own); };
  const only=(kind,edit)=>(page,doc)=>{ if (page.kind===kind) return edit(doc) ?? doc; return doc; };
  for (const [change,want] of [
    [()=>"<!doctype html><title>Shop</title>",/no league at this address/],
    [()=>"{",/no league at this address/],
    [()=>"null",/no league at this address/],
    [()=>"[]",/no league at this address/],
    [only("seasons",d=>{d.format="mssb-league-api-v2";}),/needs a newer Front Office/],
    [only("manifest",d=>{d.format="mssb-league-manifest-v2";}),/needs a newer Front Office/],
    [only("roster",d=>{d["Roster Format"]=2;}),/needs a newer Front Office/],
    [only("season",d=>{d.format="mssb-league-manifest-v1";}),/no league at this address/],
    [only("season",d=>{d.season.id=own;}),/does not understand/],
    [only("club",d=>{d.club.id=rival;}),/does not understand/],
    [only("roster",d=>{d.ID="0".repeat(32);}),/does not understand/]
  ]) await assert.rejects(join(change),want);
  assert.deepEqual(await shelf.list(),[]);
});

test("every kept field is checked",async()=>{
  const site=leagueSite(season), pages={};
  for (const kind of ["season","club","manifest","roster"]) pages[kind]=JSON.parse((await site.read({page:{kind,season:season.id,club:own}})).body);
  const read=(kind,edit=()=>{})=>{
    const doc=clone(pages[kind]);
    edit(doc);
    return readAnswer({kind,season:season.id,club:own},JSON.stringify(doc));
  };
  for (const [kind,edit] of [
    ["season",d=>{d.clubs[0].primary="red;background:url(x)";}],
    ["season",d=>{d.clubs[0].id="__proto__";}],
    ["season",d=>{d.clubs[0].name="x".repeat(65);}],
    ["season",d=>{d.clubs[0].name="a\u0000b";}],
    ["season",d=>{d.clubs[0].name="‮";}],
    ["season",d=>{d.clubs[0].name=["a"];}],
    ["season",d=>{d.clubs[1].id=d.clubs[0].id;}],
    ["season",d=>{d.clubs=Array(65).fill(d.clubs[0]);}],
    ["season",d=>{d.games[0].away=d.season.id;}],
    ["season",d=>{d.games[0].home=d.games[0].away;}],
    ["season",d=>{d.games[0].result.away=-1;}],
    ["season",d=>{d.games[0].result.away="5";}],
    ["season",d=>{d.games[0].week=0;}],
    ["season",d=>{d.standings.rows[0].wins=1.5;}],
    ["season",d=>{d.standings.rows[0].club=d.season.id;}],
    ["season",d=>{d.players[0].charId=54;}],
    ["season",d=>{d.players[0].number="1234";}],
    ["season",d=>{d.publishedAt="yesterday";}],
    ["season",d=>{d.version=0;}],
    ["season",d=>{delete d.games;}],
    ["club",d=>{d.lineup.pop();}],
    ["club",d=>{d.lineup[0].fieldingPos=9;}],
    ["club",d=>{d.lineup[0].id=d.lineup[1].id;}],
    ["club",d=>{d.lineup[0].battingHand=null;}],
    ["manifest",d=>{d.rio.tag_set_id="41";}],
    ["manifest",d=>{d.clubs[0].roster="https://evil.example/x.json";}],
    ["roster",d=>{d.Players.length=8;}],
    ["roster",d=>{d.Players[0].CharID=99;}],
    ["roster",d=>{d.Players[0].Captain=true;}],
    ["roster",d=>{d.Name="../../x\u0007";}]
  ]) assert.throws(()=>read(kind,edit),/does not understand/,kind+" "+edit);

  // Unknown fields are allowed and not kept. Signs that turn the writing direction around are taken out.
  const clean=read("season",d=>{ d.extra={a:1}; d.clubs[0].extra="x"; d.clubs[0].name="Ow‮ls"; });
  assert.equal(clean.extra,undefined);
  assert.equal(clean.clubs[0].extra,undefined);
  assert.equal(clean.clubs[0].name,"Owls");
  assert.deepEqual(read("manifest",d=>{d.uniforms=[{file:"x"}];}).uniforms,[]);
  const roster=read("roster",d=>{d["Texture Pack"]={Name:"x"}; d.Players[0]["Home Uniform"]="../x";});
  assert.deepEqual(roster,read("roster"));
  // Names stay text. The screen never makes HTML from them.
  assert.equal(read("season",d=>{d.clubs[0].name="<img src=x onerror=alert(1)>";}).clubs[0].name,"<img src=x onerror=alert(1)>");
  for (const file of ["my-league","joined-league","league-news","setup-check","next-game"])
    assert.doesNotMatch(readFileSync(new URL("../ui/"+file+".mjs",import.meta.url),"utf8"),/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
});

test("a trade changes the roster and is told in plain words",async()=>{
  const [a,b]=[0,1].map(i=>season.players[season.clubs[i].lineup[4].player]);
  const {league}=await after(s=>swapPlayers(s,[own,4],[rival,4]));
  const ids=league.clubs[own].lineup.map(p=>p.id);
  assert.ok(ids.includes(b.id) && !ids.includes(a.id));
  assert.equal(league.rosters[own].Players[4]["Player ID"],b.id);
  assert.deepEqual(league.news.lines,["Trade: "+b.name+" came from "+nameOf(rival)+".","Trade: "+a.name+" went to "+nameOf(rival)+"."]);
  assert.equal(league.news.since,1_800_000_000_000);
  const {league:other}=await after(s=>swapPlayers(s,[own,4],[rival,4]),season.clubs[2].id);
  assert.equal(other.news,null);
});

test("lineups, results and moved games are told in plain words",async()=>{
  const lines=async change=>(await after(change)).league.news?.lines ?? [];
  const mine=s=>s.clubs[0], who=i=>season.players[season.clubs[0].lineup[i].player].name;
  const swap=(list,i,j)=>{ [list[i],list[j]]=[list[j],list[i]]; };
  const order=(await lines(s=>{ swap(mine(s).lineup,0,1); }));
  assert.equal(order.length,1);
  assert.ok(order[0].startsWith("New batting order: "+who(1)+", "+who(0)+", "));
  const fields=["P","C","1B","2B","3B","SS","LF","CF","RF"], pos=season.clubs[0].lineup.map(p=>p.fieldingPos);
  assert.deepEqual(await lines(s=>{ const l=mine(s).lineup; [l[0].fieldingPos,l[1].fieldingPos]=[pos[1],pos[0]]; }),
    ["New positions: "+who(0)+" plays "+fields[pos[1]]+" and "+who(1)+" plays "+fields[pos[0]]+"."]);
  const reserve=season.players[season.clubs[0].bench].name;
  assert.deepEqual(await lines(s=>{ const c=mine(s); [c.lineup[8].player,c.bench]=[c.bench,c.lineup[8].player]; }),
    [reserve+" is in the lineup now.",who(8)+" is on the bench now."]);
  assert.deepEqual(await lines(s=>{ const p=s.players[mine(s).lineup[3].player]; p.number="99"; p.battingHand=1-p.battingHand; }),
    [who(3)+" has number 99 now.",who(3)+" bats "+(season.players[season.clubs[0].lineup[3].player].battingHand ? "right" : "left")+" now."]);

  const isMine=g=>g.away===own || g.home===own;
  const open=season.games.findIndex(g=>!g.result && isMine(g)), done=season.games.findIndex(g=>g.result && isMine(g));
  const g=season.games[open], other=nameOf(g.away===own ? g.home : g.away);
  const result=(away,home)=>({...clone(season.games[done].result),away,home});
  const win=g.away===own ? [7,2] : [2,7];
  // The example's player lines do not matter for the score.
  assert.deepEqual(await lines(s=>{ s.games[open].result=result(...win); }),["You won 7–2: "+g.round+" against "+other+"."]);
  assert.deepEqual(await lines(s=>{ s.games[open].result=result(...win.toReversed()); }),["You lost 2–7: "+g.round+" against "+other+"."]);
  const d=season.games[done], rivalName=nameOf(d.away===own ? d.home : d.away);
  assert.deepEqual(await lines(s=>{ s.games[done].result.away=40; s.games[done].result.home=40; }),
    ["The result was corrected to 40–40: "+d.round+" against "+rivalName+"."]);
  assert.deepEqual(await lines(s=>{ s.games[open].round="Week 9 · Game 1"; s.games[open].week=9; }),
    ["Game moved: "+g.round+" against "+other+" is now Week 9 · Game 1."]);
  assert.deepEqual(await lines(s=>{ s.games.splice(open,1); }),["No longer on your schedule: "+g.round+" against "+other+"."]);
  assert.deepEqual(await lines(s=>{ s.games.push({...clone(g),id:"77777777-2222-4333-8444-555555555555"}); }),["1 new game on your schedule."]);
  assert.deepEqual(await lines(s=>{ s.rio.version="2.3.9"; }),["The league now plays with Rio 2.3.9."]);
  assert.deepEqual(await lines(s=>{ s.clubs[3].name="Somebody Else"; }),[]);
});

test("the next games finish a series, follow the weeks and skip what a playoff does not need",()=>{
  const game=(id,more)=>({id,away:own,home:rival,...more});
  const s={games:[game("f",{week:"Floating"}),game("b",{week:2}),game("a",{week:1}),game("x",{week:1,away:season.id}),
    game("p1",{playoff:true,week:"Floating",seriesId:"s",of:3,result:{away:1,home:0}}),
    game("p2",{playoff:true,week:"Floating",seriesId:"s",of:3,result:{away:1,home:0}}),
    game("p3",{playoff:true,week:"Floating",seriesId:"s",of:3})]};
  assert.deepEqual(gamesToPlay(s,own).map(g=>g.id),["a","b","f"]);
  s.games[5].result={away:0,home:1};
  assert.deepEqual(gamesToPlay(s,own).map(g=>g.id),["p3","a","b","f"]);
});
