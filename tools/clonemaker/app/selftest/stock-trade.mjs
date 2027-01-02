import assert from "node:assert/strict";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {club,executeTrade,proposeTrade,standings,totals,validateBook} from "../ui/league-book.mjs";
import {changePlayer,checkMatchup,makeLineup,saveSnapshot,validateSnapshots} from "../ui/season-match.mjs";
import {addSeries} from "../ui/season-series.mjs";
import {profileKey,resolveStockArt} from "../ui/season-art.mjs";
import {readDesigns,shareDesigns} from "../ui/season-share.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {makeProof,reconcileProofs} from "../ui/season-proof.mjs";

const [samples,work,packDir,recording]=process.argv.slice(2);
if(!samples || !work) throw Error("Supply the five-DK samples folder, private working folder, optional pack and run folders.");
const read=(...path)=>JSON.parse(readFileSync(join(...path),"utf8"));
const write=(name,data)=>writeFileSync(join(work,name),JSON.stringify(data),{mode:0o600,flag:"wx"});
const checksum=bytes=>createHash("sha256").update(bytes).digest("hex");
const clean=raw=>validateSnapshots(validateBook(raw));
const initial=clean(read(samples,"Five-DK-Rehearsal.season.json"));
const {matchup:first,art:before}=await readDesigns(read(samples,"Five-DK.designs.json"),async()=>{});
const {lineup:original}=first;
const played=initial.games[0];
assert(played.result.rehearsal && original.rehearsal && original.tagSetId===-1);
assert.deepEqual(played.lineup,original);
assert.equal(played.pack.packSha256,first.packSha256);
assert.equal(played.pack.hudSha256,first.hudSha256);
const rows=lineup=>["away","home"].flatMap(side=>lineup[side].players.map((p,i)=>({
  ...p,team:lineup[side].teamId,side,club:lineup[side].abbreviation,key:16+i+(lineup[side].port===0?0:9),slot:i+1
})));
const previous=rows(original);
const profiles=new Map();
for(const p of previous){
  const {kitOverlay,playerOverlay}=before[p.playerId];
  if(kitOverlay){
    const k=profileKey("shared",p.team,p.sourceCharId,"overlay");
    if(profiles.has(k)) assert.deepEqual(profiles.get(k),kitOverlay);
    profiles.set(k,kitOverlay);
  }
  if(playerOverlay) profiles.set(profileKey("player",p.playerId,p.sourceCharId,"overlay"),playerOverlay);
}
assert.deepEqual(resolveStockArt(original,initial,profiles),before);
const A=played.away,B=played.home;
const moves=[["Cedar",A,B,6,8],["Beacon",B,A,3,7]].map(([name,from,to,order,position])=>{
  const {playerId}=previous.find(p=>p.team===from && p.displayName===name);
  return {from,to,playerId,order,position};
});
let season;
if(!packDir){
  const proposed=proposeTrade(initial,moves.map(({from,to,playerId})=>({from,to,playerId})));
  season=executeTrade(proposed,proposed.proposals.at(-1).id);
  for(const {to,playerId,order,position} of moves){
    const index=club(season,to).rows.findIndex(r=>r.playerId===playerId);
    season=changePlayer(season,to,index,{order,position});
  }
  for(const id of [A,B]) season=changePlayer(season,id,2,{position:0});
  season=addSeries(season,A,B);
  const game=season.games.at(-3);
  assert.equal(game.home,A);
  const {lineup}=makeLineup(season,game,{version:original.version,tagSetId:-1,rehearsal:true,starSkills:true,mercy:false,stadium:"Mario Stadium",
    away:{port:5,player:"CPU",logo:original.home.logo},home:{port:0,player:original.away.player,logo:original.away.logo}});
  season=saveSnapshot(season,game,lineup);
}else{
  season=clean(read(work,"trade.season.json"));
}
assert.deepEqual(season.games[0],played);
assert.equal(season.trades.length,initial.trades.length+1);
const game=season.games.at(-3);
const {lineup}=game;
const art=resolveStockArt(lineup,season,profiles);
const next=rows(lineup);
assert.equal(new Set(next.map(p=>p.playerId)).size,18);
const traded=[];
for (const p of next){
  const id=p.playerId;
  const was=previous.find(q=>q.playerId===id);
  for(const key of ["displayName","number","sourceCharId","battingHand","fieldingHand"]) assert.equal(p[key],was[key]);
  assert.deepEqual(art[id].playerOverlay,before[id].playerOverlay);
  const move=moves.find(m=>m.playerId===id);
  if(!move){
    assert.equal(was.team,p.team);
    assert.deepEqual(art[id],before[id]);
    continue;
  }
  assert.equal(move.to,p.team);
  assert.equal(move.from,was.team);
  assert.equal(p.slot,move.order+1);
  assert.equal(p.fieldingPosition,move.position);
  assert.notEqual(p.slot,was.slot);
  assert.notEqual(p.key,was.key);
  assert.notEqual(p.fieldingPosition,was.fieldingPosition);
  assert(art[id].playerOverlay && art[id].kitOverlay);
  assert.notDeepEqual(art[id].kitOverlay,before[id].kitOverlay);
  const peer=previous.find(q=>q.team===p.team && q.sourceCharId===p.sourceCharId);
  assert.deepEqual(art[id].kitOverlay,before[peer.playerId].kitOverlay);
  traded.push({name:p.displayName,number:p.number,id:id.slice(0,8),clubs:[was.club,p.club],slots:[was.slot,p.slot],
    fields:[was.fieldingPosition,p.fieldingPosition],keys:[was.key,p.key].map(n=>n.toString(16))});
}
assert.equal(traded.length,2);
console.log(traded);
if(!packDir){
  write("trade.input.json",{lineup,hud:startingHud(lineup),art});
  write("trade.season.json",season);
}else{
  const matchup=checkMatchup(read(packDir,"Matchup.json"));
  assert.deepEqual(matchup.lineup,lineup);
  const raw=readFileSync(join(packDir,"HudFiles","hud.json"));
  assert.equal(checksum(raw),matchup.hudSha256);
  assert.deepEqual(JSON.parse(raw),startingHud(lineup));
  game.pack={hudSha256:matchup.hudSha256,packSha256:matchup.packSha256};
  for(const key of Object.keys(game.pack))assert.notEqual(game.pack[key],played.pack[key]);
  const copy=shareDesigns(lineup,game.pack,art,true);
  assert.deepEqual(await readDesigns(copy,async()=>{}),{matchup,art});
  if(!recording){
    write("After-Trade.designs.json",copy);
  }else{
    const stat=join(recording,"StatFiles","MarioSuperstarBaseball");
    const files=readdirSync(stat).filter(f=>/^decoded\..+\.json$/.test(f));
    assert.equal(files.length,1);
    const report=read(stat,files[0]);
    assert.equal(report.Netplay,0);
    const opening=read(recording,"event_0a","decoded.hud.json");
    const hud=read(recording,"HudFiles","decoded.hud.json");
    const evidence=makeProof(matchup,"home",opening,{hud,report});
    const done=clean(JSON.parse(JSON.stringify(reconcileProofs(season,game,[evidence]))));
    assert.deepEqual(done.games[0],played);
    const second=done.games.at(-3);
    assert.throws(()=>reconcileProofs(done,second,[evidence]));
    assert(second.result.rehearsal && second.result.gameId!==played.result.gameId);
    assert.equal(second.result.lines.length,18);
    for(const p of next){
      const line=second.result.lines.find(r=>r.id===p.playerId);
      assert.deepEqual([line.teamId,line.name,line.number],[p.team,p.displayName,p.number]);
    }
    for(const move of moves){
      const lines=[played,second].map(g=>g.result.lines.find(p=>p.id===move.playerId));
      assert.deepEqual(lines.map(r=>r.teamId),[move.from,move.to]);
      console.log(lines.map(({name,ab,hits,hr,rbi,pitches})=>({name,ab,hits,hr,rbi,pitches})));
    }
    assert.equal(totals(done).length,0);
    assert(standings(done).every(t=>!t.wins && !t.losses));
    write("Trade-Rehearsal.season.json",done);
  }
}
