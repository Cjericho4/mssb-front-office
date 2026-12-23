// Make one accepted official Fast Reset game with synthetic names. No recorded game, account or key is used.
// node selftest/credit-fixture.mjs NEW_FOLDER   See docs/fast-reset-credit.md for the native step.
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {fixture} from "./proof-fixture.mjs";
import {stockCharacters} from "../ui/stock-results.mjs";
import {validateSnapshots} from "../ui/season-match.mjs";
import {creditStatement,makeProof,reconcileProofs} from "../ui/season-proof.mjs";

const output=process.argv[2];
if (!output) throw Error("Choose a new folder.");
const f=fixture(),{lineup}=f.matchup;
const sides=[["Away",lineup.away],["Home",lineup.home]];
const pitcher=sides.map(([,s])=>s.players.findIndex(p=>p.fieldingPosition===0));
const catcher=sides.map(([,s])=>s.players.findIndex(p=>p.fieldingPosition===1));
const homers=[[1,4,7],[5]];

// Every out is a strikeout and every hit is a solo homer, so all totals can be checked by hand.
const rows={};
for (const [label,side] of sides) side.players.forEach((p,i)=>{
  const {"Fielding Position":field,"Offensive Stats":bat,"Defensive Stats":arm,...row}=f.opening[label+" Roster "+i];
  rows[label+" Roster "+i]={...row,"Defensive Stats":{...arm},"Offensive Stats":{...bat}};
});
const runs=[0,0],next=[0,0],line=[[],[]],Events=[];
for (let inning=1;inning<=9;inning++) for (const half of [0,1]) {
  const field=1-half,arm=rows[sides[field][0]+" Roster "+pitcher[field]]["Defensive Stats"];
  line[half].push(0);
  for (let outs=0,first=true;outs<3;first=false) {
    const homer=first && homers[half].includes(inning),slot=next[half];
    const character=sides[half][1].players[slot].character;
    Events.push({"Event Num":Events.length,Inning:inning,"Half Inning":half,"Away Score":runs[0],"Home Score":runs[1],Balls:0,Strikes:homer?0:2,
      Outs:outs,"Star Chance":0,"Away Stars":0,"Home Stars":0,"Pitcher Stamina":10,"Chemistry Links on Base":0,"Pitcher Roster Loc":pitcher[field],
      "Batter Roster Loc":slot,"Catcher Roster Loc":catcher[field],RBI:Number(homer),"Num Outs During Play":Number(!homer),
      "Dead Ball Reason":"N/A","Result of AB":homer?"HR":"Strikeout",
      "Runner Batter":{"Runner Roster Loc":slot,"Runner Char Id":character,"Runner Initial Base":0,"Out Type":homer?"None":"Strikeout",
        "Out Location":0,Steal:"None","Runner Result Base":homer?4:255},
      Pitch:{"Pitcher Team Id":field,"Pitcher Char Id":sides[field][1].players[pitcher[field]].character,"Pitch Type":"Curve","Charge Type":"N/A",
        "Star Pitch":0,"Pitch Speed":150,"Ball Position - Strikezone":0.1,"In Strikezone":1,"Bat Contact Pos - X":0,"Bat Contact Pos - Z":0,DB:0,
        "Type of Swing":homer?"Slap":"Miss"}});
    const bat=rows[sides[half][0]+" Roster "+slot]["Offensive Stats"];
    bat["At Bats"]++;arm["Batters Faced"]++;arm["Pitches Thrown"]++;
    if (homer) {
      for (const k of ["Hits","Homeruns","RBI"]) bat[k]++;
      for (const k of ["Runs Allowed","Earned Runs","Hits Allowed","HRs Allowed"]) arm[k]++;
      runs[half]++;line[half][inning-1]++;
    } else {bat.Strikeouts++;arm.Strikeouts++;arm["Outs Pitched"]++;outs++;}
    next[half]=(slot+1)%9;
  }
}
for (const [index,[label,side]] of sides.entries()) side.players.forEach((p,i)=>{
  const position=f.opening[label+" Roster "+i]["Fielding Position"],arm=rows[label+" Roster "+i]["Defensive Stats"];
  arm["Batters Per Position"]=[{[position]:Events.filter(e=>e["Half Inning"]!==index).length}];
  arm["Batter Outs Per Position"]=[{[position]:27}];
  if (i===pitcher[index] || i===catcher[index]) arm["Outs Per Position"]=[{[position]:i===pitcher[index]?0:27}];
});
const {Version,GameID,TagSetID,StadiumID}=f.report;
const report={GameID,"Date - Start":"Wed Dec 23 12:00:00 2026","Date - End":"Wed Dec 23 12:40:00 2026",TagSetID,Netplay:1,"Loaded from HUD":1,
  StadiumID,"Away Player":lineup.away.player,"Home Player":lineup.home.player,"Away Logo":f.report["Away Logo"],"Home Logo":f.report["Home Logo"],
  "Away Score":runs[0],"Home Score":runs[1],"Innings Selected":9,"Innings Played":9,"Quitter Team":"None","Average Ping":10,"Lag Spikes":0,Version,
  "Character Game Stats":rows,Events};
const last=Events.at(-1);
const hud={...f.hud,...Object.fromEntries(Object.entries(last).filter(([k])=>!["Pitch","RBI","Dead Ball Reason","Result of AB"].includes(k))),
  "Event Num":last["Event Num"]+"b","Away Inning Scores":line[0],"Home Inning Scores":line[1],"Away Hits":runs[0],"Home Hits":runs[1]};
assert.deepEqual(runs,[3,1]);
assert(Object.values(rows).every(r=>stockCharacters.includes(r.CharID)));

const docs=["away","home"].map(side=>makeProof(f.matchup,side,f.opening,{hud,report}));
const book=validateSnapshots(JSON.parse(JSON.stringify(reconcileProofs(f.book,f.book.games[0],docs))));
const statement=creditStatement(book,book.games[0],docs);
mkdirSync(output,{mode:0o700});
const write=(name,data)=>writeFileSync(join(output,name),JSON.stringify(data,null,1)+"\n",{mode:0o600,flag:"wx"});
// The schedule sends the lineup from the season, so sign with that one.
assert.deepEqual(book.games[0].lineup,lineup);
write("credit-sample.json",{lineup:book.games[0].lineup,statement});
write("decoded.20261223T120000_"+lineup.away.player+"-Vs-"+lineup.home.player+"_"+GameID+".json",report);
write("decoded.hud.json",hud);
write("opening.hud.json",f.opening);
write("result-away.json",docs[0]);
write("result-home.json",docs[1]);
write("Matchup.json",f.matchup);
console.log(JSON.stringify({gameId:GameID,creditId:statement.creditId,hudSha256:statement.hudSha256,packSha256:statement.packSha256,finish:statement.finish,score:runs}));
