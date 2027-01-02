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
        row["Fielding Position"]===positions[p.fieldingPosition],"Live lineup differs at "+key+". Check the selected HUD.");
    }
  }
  return hud.GameID;
}
