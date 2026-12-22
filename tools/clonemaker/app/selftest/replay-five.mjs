import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {club,standings,totals,validateBook} from "../ui/league-book.mjs";
import {sampleSeason,changePlayer,checkMatchup,saveSnapshot,validateSnapshots} from "../ui/season-match.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {linkGame} from "../ui/season-live.mjs";
import {recordStockGame} from "../ui/stock-results.mjs";

const [dir,opening,last,source,backup]=process.argv.slice(2);
if (!dir) throw Error("Supply the stock-roundtrip export folder. For a full run add the opening decoded HUD, last decoded HUD, decoded report and a new backup path.");
const read=f=>JSON.parse(fs.readFileSync(f,"utf8"));
const {lineup:l,hudSha256,packSha256}=checkMatchup(read(path.join(dir,"Matchup.json")));
assert(l.rehearsal && l.tagSetId===-1 && l.home.player==="CPU" && l.away.player==="Summit" && !l.startMethod);
const numeric=fs.readFileSync(path.join(dir,"HudFiles/hud.json"));
assert.equal(createHash("sha256").update(numeric).digest("hex"),hudSha256);
assert.deepEqual(JSON.parse(numeric),startingHud(l));

// Only the active 18 and the two club IDs are in the export. Use fresh fixture IDs for the practice reserves and the other games.
const b=sampleSeason();
const base=changePlayer(b,b.games[0].away,2,{order:0,position:6});
const keys=new Map([[base.id,l.bookId],[base.games[0].id,l.gameId]]);
for(const side of ["away","home"]) {
  const team=club(base,base.games[0][side]);
  keys.set(team.league.teamId,l[side].teamId);
  team.rows.forEach((r,i)=>{
    const p=l[side].players[i];
    assert.equal(r.source,p.sourceCharId);
    assert.equal(r.number,p.number);
    assert.equal(r.pos,p.fieldingPosition);
    keys.set(r.playerId,p.playerId);
  });
}
assert.equal(keys.size,22);
let text=JSON.stringify(base);
for (const [key,value] of keys) text=text.replaceAll(key,value);
let book=validateBook(JSON.parse(text));
book.name="Five-player identity check · Private rehearsal";
book=saveSnapshot(book,book.games[0],l);
book.games[0].pack={hudSha256,packSha256};
validateSnapshots(book);
const copies=["away","home"].flatMap(side=>l[side].players.flatMap((p,i)=>p.sourceCharId===2 ?
  [{side,slot:i+1,name:p.displayName,number:p.number,id:p.playerId}] : []));
assert.deepEqual(copies.map(p=>p.number),["24","7","51","19","63"]);
console.log("Confirmed rehearsal lineup.",copies.map(p=>p.side+" "+p.slot+" #"+p.number).join(", "));
if (!opening) process.exit(0);
const live=read(opening);
book=linkGame(book,book.games[0],live);
console.log("Linked 18 opening rows at",live["Event Num"],"to",book.games[0].liveId);
if (!last && !source) process.exit(0);
const hud=read(last),report=read(source);
assert.equal(report.Netplay,0);
book=validateSnapshots(recordStockGame(book,l.gameId,{hud,report}));
const result=book.games[0].result;
assert(result.rehearsal && result.gameId===live.GameID);
assert.equal(totals(book).length,0);
assert.equal(standings(book).reduce((a,b)=>a+b.wins,0),0);
assert.throws(()=>recordStockGame(book,l.gameId,{hud,report}));
console.log("Final",result.away,result.home,"events",report.Events.length,"players",result.lines.length);
for (const copy of copies) {
  const {name,number,ab,hits,hr,rbi,pitches}=result.lines.find(p=>p.id===copy.id);
  assert.deepEqual([name,number],[copy.name,copy.number]);
  console.log(copy.side,copy.slot,"#"+number,name,{ab,hits,hr,rbi,pitches});
}
if (backup) fs.writeFileSync(backup,JSON.stringify(book),{flag:"wx",mode:0o600});
