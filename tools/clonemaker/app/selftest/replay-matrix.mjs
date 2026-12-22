import assert from "node:assert/strict";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {standings,totals,validateBook} from "../ui/league-book.mjs";
import {checkMatchup,validateSnapshots} from "../ui/season-match.mjs";
import {makeProof,reconcileProofs} from "../ui/season-proof.mjs";
import {startingHud} from "../ui/stock-hud.mjs";

const [folder,recordings,count="7",backup]=process.argv.slice(2);
if (!folder || !recordings || !/^[0-7]$/.test(count)) {
  throw Error("Supply matrix root, runs root, count of completed games (0 to 7) and optional new practice backup path.");
}
const file=(...p)=>JSON.parse(readFileSync(join(...p),"utf8"));
const digest=new Set(), players=new Set(), paired=new Set(),parks=new Set();
const hashes=createHash("sha256"),results=[];
let season=validateSnapshots(validateBook(file(folder,"input","matrix.season.json")));
assert.equal(season.teams.length,14);
for (let i=1;i<=7;i++) {
  const id=String(i).padStart(2,"0"),exportDir=join(folder,"games",id);
  const matchup=file(exportDir,"Matchup.json");
  const {lineup,hudSha256,packSha256}=checkMatchup(matchup);
  const raw=readFileSync(join(exportDir,"HudFiles","hud.json"));
  assert.equal(createHash("sha256").update(raw).digest("hex"),hudSha256);
  assert.deepEqual(JSON.parse(raw),startingHud(lineup));
  hashes.update(packSha256+" "+hudSha256+"\n");
  const game=season.games.find(g=>g.id===lineup.gameId);
  assert(game && !game.result && lineup.rehearsal && lineup.tagSetId===-1 && !lineup.startMethod);
  assert.deepEqual(game.lineup,lineup);
  const side=i%2 ? "away" : "home";
  assert.equal(lineup[side].port,0);
  assert.equal(lineup[side==="away"?"home":"away"].player,"CPU");
  parks.add(lineup.stadium);
  const roster=["away","home"].flatMap(key=>{
    const rows=lineup[key].players;
    const sources=new Set(rows.map(p=>p.sourceCharId));
    assert.equal(sources.size,5);
    for (const source of sources) {
      const copies=rows.filter(p=>p.sourceCharId===source);
      if (copies.length===2) paired.add(source);
      else assert.equal(copies.length,1);
    }
    return rows;
  });
  game.pack={packSha256,hudSha256};
  validateSnapshots(season);
  if (i>Number(count)) continue;
  const dir=join(recordings,"matrix"+id);
  const stats=join(dir,"StatFiles","MarioSuperstarBaseball");
  const files=readdirSync(stats).filter(f=>/^decoded\..+\.json$/.test(f));
  assert.equal(files.length,1);
  const opening=file(dir,"event_0a","decoded.hud.json");
  const hud=file(dir,"HudFiles","decoded.hud.json");
  const report=file(stats,files[0]);
  assert.equal(report.Netplay,0);
  const evidence=makeProof(matchup,side,opening,{hud,report});
  assert.throws(()=>reconcileProofs(season,game,[evidence,evidence]));
  const linked=reconcileProofs(season,game,[JSON.parse(JSON.stringify(evidence))]);
  const saved=linked.games.find(g=>g.id===game.id);
  const {result}=saved;
  assert(result.rehearsal && result.gameId===opening.GameID && !digest.has(result.gameId));
  assert.equal(result.lines.length,18);
  for (const r of roster) {
    const row=result.lines.find(p=>p.id===r.playerId);
    assert.deepEqual([row.name,row.number],[r.displayName,r.number]);
    assert(!players.has(row.id));
    players.add(row.id);
  }
  digest.add(result.gameId);
  season=validateSnapshots(validateBook(JSON.parse(JSON.stringify(linked))));
  assert.throws(()=>reconcileProofs(season,season.games.find(g=>g.id===game.id),[evidence]));
  assert.equal(totals(season).length,0);
  assert(standings(season).every(t=>!t.wins && !t.losses));
  results.push({id,side,park:lineup.stadium,liveId:result.gameId,away:result.away,home:result.home,
    innings:report["Innings Played"],events:report.Events.length,lines:result.lines.length});
}
assert.equal(parks.size,6);
assert.equal(paired.size,54);
assert.equal(players.size,18*Number(count));
if (backup) writeFileSync(backup,JSON.stringify(season),{flag:"wx",mode:0o600});
console.log(JSON.stringify({sevenPairsSha256:hashes.digest("hex"),plannedPairs:paired.size,results,credited:players.size},null,2));
