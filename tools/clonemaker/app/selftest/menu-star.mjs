import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {newId} from "../ui/league.mjs";
import {positions} from "../ui/rio-roster.mjs";
import {validateSnapshot,gameKey} from "../ui/season-match.mjs";
import {checkLiveStart} from "../ui/season-live.mjs";
import {stockCharacters,stockHands,stockLogos} from "../ui/stock-results.mjs";
import {ensureBootSupported} from "../ui/stock-hud.mjs";

const [dir,plan,scope="opening"]=process.argv.slice(2);
assert(scope==="opening" || (scope==="complete" && plan==="nine"));
assert(dir && ["defaults","nine"].includes(plan),"Supply an isolated menu recording directory and defaults or nine.");
const read=(...path)=>JSON.parse(readFileSync(join(dir,...path),"utf8"));
const {beforeStar,afterStar,inMatch,target,captainRows,captainCharacters,matchSettings}=read("memory.json");
const opening=read("event_0a","decoded.hud.json");
const resolved=read("event_0b","decoded.hud.json");
assert(Number.isInteger(target) && target>=0 && target<9);
for (const table of [beforeStar,afterStar,inMatch]) {
  assert.deepEqual(table.map(team=>team.length),[9,9]);
}
assert(beforeStar.flat().every(p=>p.star===0));
assert.equal(new Set(beforeStar.flat().map(p=>p.char)).size,18);
const expected=structuredClone(beforeStar);
const selected=expected[0][target];
assert.notEqual(selected.position,0);
function bonus(hex,deltas,max) {
  assert.match(hex,/^[0-9a-f]+$/);
  assert.equal(hex.length,2*deltas.length);
  const out=Buffer.from(hex,"hex");
  for (const [i,delta] of deltas.entries()) {
    out[i]=max===undefined ? (out[i]+delta)&255 : Math.min(max,out[i]+delta);
  }
  return out.toString("hex");
}
// StatTable bytes 0–4, 0x28–0x36 and 0x37–0x3A in the USA build.
selected.pitch=bonus(selected.pitch,[20,20,50,50,50]);
selected.stats=bonus(selected.stats,[50,50,50,50,50,0,0,50,50,0,0,0,0,0,0]);
selected.bars=bonus(selected.bars,[2,2,2,2],10);
selected.star=1;
assert.deepEqual(afterStar,expected);
assert.deepEqual(inMatch,expected);

const homeFirst=opening["Home Port"]===0;
const sideName=homeFirst?"Home":"Away";
const slots=controller=>controller===0?sideName:(homeFirst?"Away":"Home");
for (const [phase,hud] of [["0a",opening],["0b",resolved]]) {
  assert.equal(hud.GameID,opening.GameID);
  assert.equal(hud["Event Num"],phase);
  assert.equal(hud.TagSetID,-1);
  assert.equal(hud["Loaded from HUD"],0);
  assert.equal(hud["Star Skills On"],1);
  assert.equal(hud["Innings Selected"],plan==="nine"?9:5);
  assert.equal(hud["Mercy On"],Number(plan==="defaults"));
  for (const [controller,rows] of expected.entries()) {
    const label=slots(controller);
    assert.equal(hud[label+" Port"],controller===0?0:5);
    assert.equal(hud[label+" Player"],controller===0?"Local1":"CPU");
    for (const [i,p] of rows.entries()) {
      const key=label+" Roster "+i;
      const row=hud[key];
      assert.equal(row.RosterID,i);
      assert.equal(row.Team,label==="Away"?"0":"1");
      assert.equal(row.CharID,stockCharacters[p.char]);
      assert.equal(row.Superstar,p.star);
      assert.equal(row["Batting Hand"],stockHands[p.bat]);
      assert.equal(row["Fielding Hand"],stockHands[p.field]);
      assert.equal(row["Fielding Position"],positions[p.position]);
      assert.equal(row.Captain,opening[key].Captain);
      if (p.star) assert.equal(row.Captain,0);
    }
  }
}

// The game assigns logos and captain rows on exit from the lineup screen.
function side(controller) {
  const label=slots(controller);
  return {teamId:newId(),displayName:label,abbreviation:label.slice(0,3).toUpperCase(),
    player:controller===0?"Local1":"CPU",port:controller===0?0:5,
    logo:stockLogos.indexOf(opening[label+" Logo"]),
    players:expected[controller].map((r,i)=>({
      playerId:newId(),displayName:stockCharacters[r.char],number:"",character:stockCharacters[r.char],
      sourceCharId:r.char,battingHand:stockHands[r.bat],fieldingHand:stockHands[r.field],
      captain:opening[label+" Roster "+i].Captain===1,superstar:r.star===1,fieldingPosition:r.position
    }))};
}
const projected=validateSnapshot({format:"mssb-stock-lineup-v1",bookId:newId(),gameId:newId(),
  version:"2.3.0",confirmed:true,startMethod:"menu",tagSetId:-1,stadium:"Mario Stadium",
  rehearsal:true,starSkills:true,mercy:plan==="defaults",startGameId:gameKey(),agreed:false,
  home:side(homeFirst?0:1),away:side(homeFirst?1:0)});
assert.throws(()=>ensureBootSupported(projected),/Normal menus/);
const fileStart=structuredClone(projected);
delete fileStart.startMethod;
assert.throws(()=>ensureBootSupported(fileStart),/Superstar/);
if (plan==="defaults") {
  assert.throws(()=>checkLiveStart(projected,opening),/live decoded HUD/);
} else {
  assert.equal(matchSettings.innings,9);
  assert.equal(matchSettings.mercyRuns,0);
  assert.deepEqual(matchSettings.captainRowsInMatch,captainRows);
  for (const controller of [0,1]) {
    const captain=captainRows[controller];
    assert.equal(inMatch[controller][captain].char,captainCharacters[controller]);
    assert.equal(opening[slots(controller)+" Roster "+captain].Captain,1);
  }
  assert.equal(checkLiveStart(projected,opening),opening.GameID);
  assert.throws(()=>checkLiveStart(projected,resolved),/before the first play/);
  const missing=structuredClone(projected);
  missing[sideName.toLowerCase()].players[target].superstar=false;
  assert.throws(()=>checkLiveStart(missing,opening),/Live lineup differs/);
}
console.log(JSON.stringify({plan,sideName,target,character:stockCharacters[selected.char],position:positions[selected.position],
  bars:selected.bars,openingCheck:plan==="nine"?"matched projected lineup":"rejected five innings"}));

if (scope==="complete") {
  const final=read("HudFiles","decoded.hud.json");
  const folder=join("StatFiles","MarioSuperstarBaseball");
  const reports=readdirSync(join(dir,folder)).filter(name=>/^decoded\..+\.json$/.test(name));
  assert.equal(reports.length,1);
  const report=read(folder,reports[0]);
  assert.equal(report.Netplay,0);
  assert.equal(report["Quitter Team"],"None");
  assert(report["Innings Played"]>=9);
  for (const file of [final,report]) {
    for (const key of ["GameID","Version","Loaded from HUD","Innings Selected","StadiumID","TagSetID"]) {
      assert.equal(file[key],opening[key],key);
    }
  }
  const events=report.Events;
  assert(events.length>0);
  events.forEach((e,i)=>assert.equal(e["Event Num"],i));
  const last=events.at(-1);
  assert.equal(final["Event Num"],last["Event Num"]+"b");
  assert.equal(last.Inning,report["Innings Played"]);
  const {rows}=read("memory_end.json");
  assert.deepEqual(rows.map(t=>t.length),[9,9]);
  const withoutPosition=({position,...stats})=>stats;
  for (const [t,team] of inMatch.entries()) {
    for (const [i,player] of team.entries()) {
      assert.deepEqual(withoutPosition(rows[t][i]),withoutPosition(player));
      const key=slots(t)+" Roster "+i;
      for (const line of [final[key],report["Character Game Stats"][key]]) {
        for (const attr of ["Team","RosterID","CharID","Superstar","Captain","Batting Hand","Fielding Hand"])
          assert.equal(line[attr],opening[key][attr],key+" "+attr);
      }
    }
  }
  console.log(JSON.stringify({innings:last.Inning,events:events.length,away:report["Away Score"],
    home:report["Home Score"],checkedRows:18}));
}
