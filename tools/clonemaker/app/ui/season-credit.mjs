// Extra evidence for an official game that starts from a Front Office file.
// Rio marks every such game "Loaded from HUD", like a resumed or practiced one. Nothing here removes that mark.
import {startingHud} from "./stock-hud.mjs";
import {encodeRio,sha256} from "./sha256.mjs";

export const creditFormat="mssb-desk-credit-v1";
const digest=value=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const mercyLead=10,lastInning=12;
const labels=["Away","Home"];
const counts=["Balls","Strikes","Outs","Star Chance","Chemistry Links on Base",...labels.flatMap(s=>[s+" Hits",s+" Stars"])];
const lines=labels.map(s=>s+" Inning Scores");
const groups={
  "Offensive Stats":[["At Bats","Hits","Singles","Doubles","Triples","Homeruns","Successful Bunts","Sac Flys","Strikeouts",
    "Walks (4 Balls)","Walks (Hit)","RBI","Bases Stolen","Star Hits"],[]],
  "Defensive Stats":[["Batters Faced","Runs Allowed","Earned Runs","Batters Walked","Batters Hit","Hits Allowed","HRs Allowed",
    "Pitches Thrown","Strikeouts","Star Pitches Thrown","Big Plays","Outs Pitched"],
    ["Batters Per Position","Batter Outs Per Position","Outs Per Position"]]
};
function check(ok,message) {
  if (!ok) throw Error(message);
}

/** Official Fast Reset games need this evidence. Practice and menu games keep their own checks and never earn credit here. */
export const needsProof=lineup=>lineup?.rehearsal===false && !Object.hasOwn(lineup,"startMethod");

export function checkStartingFile(lineup,pack) {
  check(pack.hudSha256===sha256(encodeRio(startingHud(lineup))),
    "The starting file differs from the one for this scheduled lineup. Build the matchup again before play.");
}

/** Rio's 0a frame. A resumed game also starts at 0a with a new ID, but it keeps its count, line score or stats. */
export function freshOpening(hud) {
  const stop="This game did not start fresh. A resumed or edited start cannot earn credit. Check ";
  const result={};
  for (const key of counts) {
    check(hud[key]===0,stop+key+".");
    result[key]=0;
  }
  for (const key of lines) {
    check(Array.isArray(hud[key]) && hud[key].length===1 && hud[key][0]===0,stop+key+".");
    result[key]=[0];
  }
  result.rows=Object.fromEntries(labels.flatMap(side=>Array.from({length:9},(_,i)=>{
    const name=side+" Roster "+i,row=hud[name],saved={};
    for (const [group,[zero,empty]] of Object.entries(groups)) {
      const stats=row?.[group];
      check(stats && zero.every(k=>stats[k]===0) && empty.every(k=>Array.isArray(stats[k]) && !stats[k].length),
        stop+"the stats at "+name+".");
      saved[group]=Object.fromEntries([...zero.map(k=>[k,0]),...empty.map(k=>[k,[]])]);
    }
    const arm=row["Defensive Stats"];
    check(arm.Stamina===10 && arm["Was Pitcher"]===Number(row["Fielding Position"]==="P"),stop+"the pitcher at "+name+".");
    Object.assign(saved["Defensive Stats"],{Stamina:10,"Was Pitcher":arm["Was Pitcher"]});
    return [name,saved];
  })));
  return result;
}

/**
 * The end rule in match_flow.c, endOfGameCheck. The last frame holds the score from before the last play,
 * so the final score comes from the report. Mercy never ends a game after a top half.
 */
export function finishOf(hud,report) {
  const lead=report["Home Score"]-report["Away Score"],bottom=hud["Half Inning"]===1;
  const outs=[hud.Outs,hud["Num Outs During Play"]];
  check(outs.every(n=>Number.isInteger(n) && n>=0 && n<=3),"Check the outs on the last play.");
  check(lead!==0,"A tied report cannot earn credit. It cannot show whether a winning run is missing. Ask the organizer for a ruling.");
  check(outs[0]+outs[1]===3 || (bottom && lead>0),"The last half inning is not complete. This game stopped early.");
  check(hud.Inning<=lastInning,"Check the number of innings.");
  for (const [i,e] of report.Events.entries()) {
    const last=report.Events[i-1];
    if (!last) check(e["Away Score"]===0 && e["Home Score"]===0,"This game did not start at 0–0.");
    else if (last["Half Inning"]!==e["Half Inning"] && e.Inning>=9) {
      const ahead=e["Home Score"]-e["Away Score"];
      check(e["Half Inning"]===1 ? ahead<=0 : e.Inning===9 || ahead===0,"This report continues after the game was over.");
    }
  }
  if (hud.Inning>=9) {
    check(bottom || lead>0,"The Home team still had to bat. This game stopped early.");
    return "regulation";
  }
  check(hud["Mercy On"]===1,"This game ended before the ninth inning and mercy is off.");
  check(bottom && Math.abs(lead)>=mercyLead,"This game ended before the ninth inning without a ten-run lead after a full inning.");
  return "mercy";
}

/** Checked again whenever a season is opened, restored or saved. */
export function checkCreditRecord(game,used) {
  const {proof,rehearsal}=game.result;
  if (proof===undefined) return;
  check(needsProof(game.lineup) && rehearsal===false && game.result.loadedFromHud===true &&
    Object.keys(proof).length===6 && uuid(proof.creditId) && digest(proof.evidenceSha256) &&
    ["regulation","mercy"].includes(proof.finish) && Array.isArray(proof.captures) && proof.captures.length===2 &&
    proof.captures.every(uuid) && proof.captures[0]!==proof.captures[1] &&
    proof.hudSha256===game.pack?.hudSha256 && proof.packSha256===game.pack?.packSha256,"Check the saved proof for this result.");
  checkStartingFile(game.lineup,proof);
  for (const id of [proof.creditId,...proof.captures]) {
    check(!used.has(id),"Two results use the same proof.");
    used.add(id);
  }
}
