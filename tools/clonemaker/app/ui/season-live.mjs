import {ensureBootSupported} from "./stock-hud.mjs";
import {stockLogos,checkPack,checkOpening,checkPlayerIds} from "./stock-results.mjs";
import {positions} from "./rio-roster.mjs";
import {validateBook} from "./league-book.mjs";
import {checkRioVersion} from "./rio-versions.mjs";
import {currentLineup,validateSnapshot,sides} from "./season-match.mjs";

export const liveId=value=>typeof value==="string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(value);
function check(ok,reason) {
  if (!ok) throw Error(reason);
}
const onOff=value=>value===1 || value===true ? "on" : "off";
const called=p=>(p.number ? "#"+p.number+" " : "")+p.displayName;

// In Quick Match people choose these by hand in the lobby, so say which one is wrong.
function checkLobby(l,hud) {
  const again=" Stop this game. Correct it in the lobby and start again.";
  for (const [name,actual,wanted] of [
    ["Game Mode ID",hud.TagSetID,l.tagSetId],["Stadium",hud.StadiumID,l.stadium],["Innings",hud["Innings Selected"],9],
    ["Star skills",onOff(hud["Star Skills On"]),onOff(l.starSkills)],["Mercy",onOff(hud["Mercy On"]),onOff(l.mercy)],
    ["Home team",hud["Home Player"],l.home.player],["Away team",hud["Away Player"],l.away.player]
  ]) check(actual===wanted,name+" is "+actual+" in Rio. The confirmed matchup has "+wanted+"."+again);
  for (const [side,label] of [["away","Away"],["home","Home"]]) {
    const logo=stockLogos[l[side].logo];
    check(hud[label+" Logo"]===logo,l[side].displayName+" has the logo "+hud[label+" Logo"]+" in Rio. The confirmed matchup has "+logo+
      ". Save the roster from this matchup again. Then start the game again.");
  }
}

// Names what differs. Two copies of a character that changed batting spots show up by their positions.
function rowProblem(club,i,p,players,row) {
  const spot=club+", batter "+(i+1)+" ("+called(p)+")";
  const facts=[["character","CharID",p.character],["Superstar","Superstar",Number(p.superstar)],["captain","Captain",Number(p.captain)],
    ["batting hand","Batting Hand",p.battingHand],["throwing hand","Fielding Hand",p.fieldingHand],
    ["position","Fielding Position",positions[p.fieldingPosition]]].filter(([,key,value])=>row?.[key]!==value);
  if (!facts.length) return spot+": check the selected HUD.";
  const text=value=>value===undefined ? "missing" : value===1 ? "yes" : value===0 ? "no" : value;
  const list=facts.map(([name,key,value])=>name+" is "+text(row?.[key])+" in Rio and "+text(value)+" in the confirmed lineup").join("; ");
  const other=facts.some(([name])=>name==="position") && players.find(q=>q!==p && q.sourceCharId===p.sourceCharId &&
    row["CharID"]===p.character && positions[q.fieldingPosition]===row["Fielding Position"]);
  return spot+": "+list+"."+(other ? " That is the position of "+called(other)+", also "+p.character+". The two may have changed places." : "");
}

export function discardAttempt(book,g) {
  const id=g.liveId ?? g.result?.gameId;
  check(book.games.includes(g) && g.seriesId && liveId(id) && (!g.result || g.result.rehearsal),
    "Only abort a live game or clear a rehearsal.");
  const copy={...g};
  delete copy.liveId;
  if (g.result) {
    delete copy.result;
    delete copy.pitching;
    delete copy.tradeCount;
    delete copy.lineup;
    delete copy.pack;
  }
  const discardedGameIds=[...book.discardedGameIds ?? [],id];
  return validateBook({...book,discardedGameIds,games:book.games.map(item=>item===g ? copy : item)});
}

export function linkGame(book,g,hud) {
  check(book.games.includes(g) && !g.result && g.pack && !g.liveId,"Choose a built matchup without a linked game.");
  const l=currentLineup(book,g);
  check(l.bookId===book.id && l.gameId===g.id,"Check the confirmed matchup.");
  check(sides.every(side=>g[side]===l[side].teamId),"Check the scheduled clubs.");
  checkPack(l,g.pack);
  checkLiveStart(l,hud);
  check(!book.games.some(item=>item.liveId===hud.GameID || item.result?.gameId===hud.GameID),
    "This live game already belongs to a matchup.");
  return validateBook({...book,games:book.games.map(x=>x===g ? {...x,liveId:hud.GameID} : x)});
}

export function checkLiveStart(l,hud) {
  validateSnapshot(l);
  if (!l.startMethod) ensureBootSupported(l);
  checkRioVersion(l,hud,"opening HUD");
  if (l.startMethod==="rosters" && hud["Loaded from HUD"]===0) checkLobby(l,hud);
  check(liveId(hud?.GameID) && hud.GameID!==l.startGameId && hud["Loaded from HUD"]===Number(!l.startMethod) &&
    hud.TagSetID===l.tagSetId && hud.StadiumID===l.stadium &&
    hud["Innings Selected"]===9 && hud["Mercy On"]===Number(l.mercy) &&
    hud["Star Skills On"]===Number(l.starSkills),"Choose the live decoded HUD after this matchup starts in Rio.");
  check(hud.Inning===1 && hud["Half Inning"]===0 && hud["Away Score"]===0 && hud["Home Score"]===0 &&
    hud["Event Num"]==="0a","Link the live decoded HUD before the first play.");
  // First the IDs: they say most clearly that Rio started another game than the one from the rosters.
  checkPlayerIds(l,hud,"opening HUD");
  checkOpening(l,hud);
  for (const side of sides) {
    const expected=l[side];
    const label=side==="away" ? "Away" : "Home";
    check(expected.player===hud[label+" Player"] &&
      hud[label+" Port"]===(expected.player==="CPU" ? 5 : expected.port) &&
      hud[label+" Logo"]===stockLogos[expected.logo],"Check the "+label+" name, controller and logo.");
    for (const [i,p] of expected.players.entries()) {
      const key=label+" Roster "+i,row=hud[key];
      check(row?.RosterID===i && row.Team===(side==="away" ? "0" : "1") &&
        row.CharID===p.character && row.Superstar===Number(p.superstar) && row.Captain===Number(p.captain) &&
        row["Batting Hand"]===p.battingHand && row["Fielding Hand"]===p.fieldingHand &&
        row["Fielding Position"]===positions[p.fieldingPosition],
        "Live lineup differs at "+key+". "+rowProblem(expected.displayName,i,p,expected.players,row));
    }
  }
  return hud.GameID;
}
