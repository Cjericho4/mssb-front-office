import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

const files=process.argv.slice(2);
if(files.length!==5) throw Error("Supply Matchup.json, the decoded report, and the decoded HUD before the swap, at the next pitch, and after it.");
const [match,report,before,pitch,after]=files.map(file=>JSON.parse(readFileSync(file,"utf8")));
const {lineup}=match;
assert.equal(lineup.version,"2.3.0");
assert.equal(report.Version,lineup.version);
assert.equal(report.TagSetID,lineup.tagSetId);
assert.equal(report["Quitter Team"],"None");
const players=report["Character Game Stats"];
const hud=[before,pitch,after];
const get=(side,i)=>side+" Roster "+i;
const names=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const getMap=(h,side)=>Array.from({length:9},(_,i)=>h[get(side,i)]["Fielding Position"]);
assert.match(before["Event Num"],/^\d+b$/);
const first=Number(before["Event Num"].slice(0,-1))+1;
assert.equal(pitch["Event Num"],first+"a");
assert.equal(after["Event Num"],first+"b");
for(const h of hud){
  assert.equal(h.GameID,report.GameID);
  assert.equal(h.Inning,before.Inning);
  assert.equal(h["Half Inning"],before["Half Inning"]);
}
const changed=before["Half Inning"]===0?"Home":"Away";
const start=getMap(before,changed),provisional=getMap(pitch,changed),end=getMap(after,changed);
const moved=start.flatMap((p,i)=>p===end[i]?[]:[i]);
assert.equal(moved.length,2);
assert.equal(start[moved[0]],end[moved[1]]);
assert.equal(start[moved[1]],end[moved[0]]);
const events=report.Events;
assert.ok(events.length>0);
const rows=[],summary={};
let contacts=0;
for(const side of ["Away","Home"]){
  const roster=lineup[side.toLowerCase()].players;
  const visible=side==="Home"?0:1;
  const plays=events.filter(e=>e["Half Inning"]===visible);
  const complete=plays.filter(e=>e["Result of AB"]!=="None").length;
  const counts=[];
  for(const h of hud) assert.deepEqual(getMap(h,side).sort(),[...names].sort());
  for(const [i,p] of roster.entries()){
    const row=get(side,i),stats=players[row];
    for(const value of [stats,...hud.map(h=>h[row])]){
      assert.equal(value.CharID,p.character);
      assert.equal(value.RosterID,i);
      assert.equal(String(value.Team),String(1-visible));
      assert.equal(value["Batting Hand"],p.battingHand);
      assert.equal(value["Fielding Hand"],p.fieldingHand);
      assert.equal(Number(value.Captain),Number(p.captain));
      assert.equal(Number(value.Superstar),Number(p.superstar));
    }
    assert.equal(before[row]["Fielding Position"],names[p.fieldingPosition]);
    const def=stats["Defensive Stats"],bat=stats["Offensive Stats"],byPosition=def["Batters Per Position"];
    const n=byPosition.flatMap(o=>Object.values(o)).reduce((a,b)=>a+b,0);
    counts.push(n);
    rows.push({side,slot:i,number:p.number,character:p.character,ab:bat["At Bats"],hits:bat.Hits,pitches:def["Pitches Thrown"],byPosition});
  }
  for(const e of plays){
    const f=e.Pitch?.Contact?.["First Fielder"];
    if(!f || !Number.isInteger(f["Fielder Roster Location"]))continue;
    const i=f["Fielder Roster Location"];
    const map=side===changed && e["Event Num"]>=first?after:before;
    assert.equal(f["Fielder Position"],map[get(side,i)]["Fielding Position"],"Contact position at event "+e["Event Num"]);
    assert.equal(f["Fielder Character"],roster[i].character);
    contacts++;
  }
  summary[side]={completedBatters:complete,counts,differences:counts.map(n=>complete-n)};
}
assert.equal(new Set([...lineup.home.players,...lineup.away.players].map(p=>p.playerId)).size,18);
assert.ok(contacts>0);
console.log(JSON.stringify({version:report.Version,innings:report["Innings Played"],score:{away:report["Away Score"],home:report["Home Score"]},
  events:events.length,contacts,finalHalf:events.at(-1)["Half Inning"],finalOutcome:events.at(-1)["Result of AB"],
  swap:{side:changed,slots:moved,observations:hud.map(h=>({event:h["Event Num"],positions:moved.map(i=>getMap(h,changed)[i])}))},
  summary,rows},null,2));
