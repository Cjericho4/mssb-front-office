import assert from "node:assert/strict";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {validateBook,standings,totals} from "../ui/league-book.mjs";
import {makeLineup,saveSnapshot,validateSnapshots,checkMatchup} from "../ui/season-match.mjs";
import {makeProof,reconcileProofs} from "../ui/season-proof.mjs";
import {readDesigns,shareDesigns} from "../ui/season-share.mjs";
import {profileKey,resolveStockArt} from "../ui/season-art.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {canonicalTestLayer,testLayer} from "./test-layer.mjs";

const reverse=process.argv[2]==="--reverse-dks";
const [dir,pack,run]=process.argv.slice(reverse?3:2);
if(!dir)throw Error("Supply the historical working folder, optional export and optional recording directory.");
const read=(...path)=>JSON.parse(readFileSync(join(...path),"utf8"));
const write=(file,body)=>writeFileSync(join(dir,file),JSON.stringify(body),{mode:0o600,flag:"wx"});
const clean=book=>validateSnapshots(validateBook(book));
const season=clean(read(dir,"Season-2-Practice.season.json"));
const game=season.games[0];
const leagueRows=readFileSync(join(dir,"Season-2-ids.csv"),"utf8").trim().split(/\r?\n/).slice(1);
const lookup=new Map(leagueRows.map(line=>{
  const [year,,id,pid,club,native]=line.split(",");
  assert.equal(year,"2");
  return [pid,{id:Number(id),club,native:Number(native)}];
}));
assert.equal(lookup.size,140);
const {lineup}=pack?checkMatchup(read(pack,"Matchup.json")):makeLineup(season,game,{
  tagSetId:-1,rehearsal:true,starSkills:true,mercy:false,stadium:"DK Jungle",
  home:{port:0,player:"Local1",logo:32},away:{port:5,player:"CPU",logo:33}});
const confirmed=saveSnapshot(season,game,lineup);
assert.equal(lineup.tagSetId,-1);
assert(lineup.rehearsal && !lineup.startMethod && lineup.home.port===0 && lineup.home.player==="Local1" && lineup.away.player==="CPU");
assert.equal(lineup.stadium,"DK Jungle");

const grid={
  "1":[4,12,4,4,4,4,14],"2":[14,17,1,6,8,16,31],"3":[30,1,1,14,1,1,30],
  "6":[14,16,16,30,17,17,14],"8":[14,17,17,14,17,17,14]
};
function numberLayer(number) {
  const draw=(x,y)=>{
    const col=Math.floor((x-10)/4),row=Math.floor((y-18)/4);
    return col>=0 && col<11 && col!==5 && row>=0 && row<7 &&
      !!(grid[number[Number(col>5)]][row] & (16>>(col%6)));
  };
  return testLayer((x,y)=>{
    if(draw(x,y))return [255,252,231,255];
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(draw(x+i,y+j))return [13,24,35,248];
    return [0,0,0,0];
  });
}
const profiles=new Map();
const homePicks=reverse?[382,381]:[381,382];
const texture="t02_64x64.png";
for(const side of ["home","away"]){
  const group=lineup[side],home=side==="home";
  const picks=group.players.filter(p=>p.sourceCharId===2);
  assert.deepEqual(picks.map(p=>lookup.get(p.playerId).id),home?homePicks:[361,363]);
  const shirt=testLayer((x,y)=>{
    const stripe=y%60===6 || y===57;
    if(stripe || y===8 || y===55)return home?[255,210,102,245]:[255,233,201,245];
    if(x%9===4)return home?[110,183,163,222]:[238,150,145,222];
    return home?[12,78,67,204]:[144,38,61,204];
  });
  profiles.set(profileKey("shared",group.teamId,2,"overlay"),{[texture]:shirt});
  for(const p of group.players){
    const row=lookup.get(p.playerId);
    assert.equal(group.abbreviation,row.club);
    assert.equal(p.sourceCharId,row.native);
    if(row.native!==2)continue;
    assert.equal(p.displayName,"DK "+row.id);
    assert.equal(p.number,String(row.id%100));
    profiles.set(profileKey("player",p.playerId,2,"overlay"),{[texture]:numberLayer(p.number)});
  }
}
const art=resolveStockArt(lineup,confirmed,profiles);
const data={lineup,hud:startingHud(lineup),art};
if(!pack){
  write("season2.input.json",data);
}else{
  const saved=read(dir,"season2.input.json");
  const normalized=structuredClone(saved);
  for (const layers of Object.values(normalized.art)) {
    for (const map of [layers.kitOverlay,layers.playerOverlay]) {
      if (map) map[texture]=canonicalTestLayer(map[texture]);
    }
  }
  assert.deepEqual(data,normalized);
  const matchup=checkMatchup(read(pack,"Matchup.json"));
  const raw=readFileSync(join(pack,"HudFiles","hud.json"));
  assert.deepEqual(JSON.parse(raw),data.hud);
  assert.equal(createHash("sha256").update(raw).digest("hex"),matchup.hudSha256);
  const linked=confirmed.games[0];
  linked.pack={packSha256:matchup.packSha256,hudSha256:matchup.hudSha256};
  const designs=shareDesigns(lineup,linked.pack,saved.art,true);
  assert.deepEqual(await readDesigns(designs,async()=>{}),{matchup,art:saved.art});
  if(!run){
    write("Season-2-Matchup.designs.json",designs);
    write("Season-2-Matchup.season.json",clean(confirmed));
  }else{
    const opening=read(run,"event_0a","decoded.hud.json");
    const hud=read(run,"HudFiles","decoded.hud.json");
    const stats=join(run,"StatFiles","MarioSuperstarBaseball");
    const reports=readdirSync(stats).filter(f=>/^decoded\..+\.json$/.test(f));
    assert.equal(reports.length,1);
    const report=read(stats,reports[0]);
    assert.equal(report.Netplay,0);
    const proof=makeProof(matchup,"home",opening,{hud,report});
    const done=clean(JSON.parse(JSON.stringify(reconcileProofs(confirmed,linked,[proof]))));
    const last=done.games[0];
    assert(last.result.rehearsal && last.result.lines.length===18);
    assert.throws(()=>reconcileProofs(done,last,[proof]));
    const picks=[];
    for(const r of last.result.lines){
      const item=lookup.get(r.id);
      assert.equal(item.club,season.teams.find(t=>t.league.teamId===r.teamId).league.abbreviation);
      if(item.native!==2)continue;
      assert.equal(r.name,"DK "+item.id);
      picks.push([item.id,r.number,r.hits,r.ab,r.hr,r.rbi,r.pitches]);
    }
    assert.deepEqual(picks.map(row=>row[0]),[361,363,...homePicks]);
    assert.equal(totals(done).length,0);
    assert(standings(done).every(t=>!t.wins && !t.losses));
    console.log(picks);
    write("Season-2-Rehearsal.season.json",done);
  }
}
console.log("Season 2 fixture verified against 18 league IDs. Offline practice only.");
