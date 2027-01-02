import {stockCharacters,stockHands,newGameMethods,validateLineup,ensureBootSupported} from "./stock-hud.mjs";
import {encodeRio,sha256} from "./sha256.mjs";
import {reviewPitching} from "./season-series.mjs";
import {validateBook} from "./league-book.mjs";
import {checkRioVersion,defaultRio,isTestBuild} from "./rio-versions.mjs";
import {needsProof} from "./season-credit.mjs";

export {stockCharacters,stockHands};

export const stockLogos = Object.freeze([
  "Mario Sunshines","Mario All Stars","Mario Fireballs","Mario Heroes",
  "Luigi Mansioneers","Luigi Leapers","Luigi Vacuums","Luigi Gentlemen",
  "Peach Monarchs","Peach Princesses","Peach Dynasties","Peach Roses",
  "Daisy Queen Bees","Daisy Petals","Daisy Cupids","Daisy Lillies",
  "Yoshi Islanders","Yoshi Flutters","Yoshi Speed Stars","Yoshi Eggs",
  "Birdo Bows","Birdo Fans","Birdo Models","Birdo Beauties",
  "Wario Greats","Wario Beasts","Wario Steakheads","Wario Garlics",
  "Waluigi Flankers","Waluigi Mashers","Waluigi Smart Alecks","Waluigi Mystiques",
  "DK Kongs","DK Animals","DK Wild Ones","DK Explorers",
  "Diddy Tails","Diddy Red Caps","Diddy Ninjas","Diddy Survivors",
  "Bowser Monsters","Bowser Black Stars","Bowser Blue Shells","Bowser Flames",
  "Jr Pixies","Jr Rookies","Jr Bombers","Jr Fangs"
]);

const slot = n => Number.isInteger(n) && n >= 0 && n < 9;
const score = n => Number.isInteger(n) && n >= 0 && n <= 65535;
function check(ok, message) {
  if (!ok) throw Error(message);
}

/** A game from rosters installs no pack and no file. Its only fingerprint is the confirmed lineup. */
export const rosterPack=lineup=>({lineupSha256:sha256(encodeRio(lineup))});

export function checkPack(lineup,pack) {
  if (lineup.startMethod==="rosters") {
    check(pack && Object.keys(pack).every(k=>!["packSha256","hudSha256"].includes(k)) &&
      pack.lineupSha256===rosterPack(lineup).lineupSha256,"The fingerprint does not fit this lineup. Save the matchup again.");
    return "lineupSha256";
  }
  const menu=lineup.startMethod==="menu";
  const key=menu ? "lineupSha256" : "hudSha256";
  const sha=s=>typeof s==="string" && /^[a-f0-9]{64}$/.test(s);
  check(sha(pack?.packSha256) && sha(pack[key]) && !Object.hasOwn(pack,menu ? "hudSha256" : "lineupSha256"),
    "Invalid matchup fingerprints for this start method.");
  return key;
}

// A private build of Rio copies each roster's "Player ID" to the player's row. Released versions write no IDs,
// so none at all is fine: the confirmed batting order decides then. A part of them, or a wrong one, is not.
export function checkPlayerIds(lineup,rows,file="Rio file") {
  const name=p=>(p.number ? "#"+p.number+" " : "")+(p.displayName || p.character);
  const all=["away","home"].flatMap(side=>lineup[side].players.map((p,i)=>
    ({p,id:rows?.[(side==="away" ? "Away" : "Home")+" Roster "+i]?.["Player ID"],
      spot:(lineup[side].displayName || "The "+side+" club")+", batter "+(i+1)})));
  if (all.every(r=>r.id===undefined)) {
    check(!isTestBuild(lineup),
      "The "+file+" has no player IDs. This matchup is for the private test build of Rio, which writes them. For Quick Match in Rio "+defaultRio+", confirm the lineup again.");
    return false;
  }
  const next=" Compare the original Rio files with the confirmed lineup. Do not record this game before you know why.";
  for (const {p,id,spot} of all) {
    check(typeof id==="string",spot+": the "+file+" has no player ID for "+name(p)+", but it has IDs for others."+next);
    const other=all.find(r=>r.p.playerId.toLowerCase()===id.toLowerCase());
    check(other?.p===p,spot+": the lineup has "+name(p)+", but the "+file+" has "+
      (other ? name(other.p) : "a player who is not in this lineup")+"."+next);
  }
  return true;
}

/**
 * Copies on one club that no value in Rio's files tells apart once the game runs. Without player IDs, only the
 * positions at the first pitch can show an exchange. If two of them traded batting spot and position, nothing does.
 */
export function sameCopies(lineup) {
  return ["away","home"].flatMap(side=>{
    const groups=new Map();
    for (const p of lineup[side].players) {
      const key=[p.sourceCharId,p.battingHand,p.fieldingHand,p.captain,p.superstar].join();
      groups.set(key,[...groups.get(key) ?? [],p]);
    }
    return [...groups.values()].filter(players=>players.length>1).map(players=>({side,players}));
  });
}

export function checkOpening(lineup,event) {
  check(event["Batter Roster Loc"]===0 &&
    event["Pitcher Roster Loc"]===lineup.home.players.findIndex(p=>p.fieldingPosition===0),
    "Check the opening batter and pitcher against the confirmed lineup.");
}

function checkFinish(report, hud) {
  const events = report.Events;
  check(report["Quitter Team"] === "None" && Array.isArray(events) && events.length &&
    events.every((e,i) => e?.["Event Num"] === i && Number.isInteger(e.Inning) && e.Inning > 0 &&
      [0,1].includes(e["Half Inning"]) && slot(e["Pitcher Roster Loc"]) && slot(e["Batter Roster Loc"])),
    "Use a complete game without a quitter or missing events.");
  let half=0;
  for (const [index,event] of events.entries()) {
    const current=2*(event.Inning-1)+event["Half Inning"];
    check(index===0 ? current===0 : current===half || current===half+1,
      "Use the final decoded HUD and the full sequence of plays from the top of the first inning.");
    half=current;
  }
  const last = events.at(-1);
  check(hud["Event Num"] === last["Event Num"] + "b" &&
    ["Inning","Half Inning","Pitcher Roster Loc","Batter Roster Loc","Away Score","Home Score"]
      .every(key => last[key] === hud[key]) &&
    report["Innings Played"] === last.Inning && (last.Inning>=9 || hud["Mercy On"]===1), "Choose the final decoded HUD for this game.");

  // Rio stores pre-play scores in the event and HUD, including on a walk-off.
  const away = report["Away Score"], home = report["Home Score"];
  const delta = home - hud["Home Score"];
  // The last play can win the game, or reach the ten-run lead before the ninth when mercy is on.
  const passes = hud["Home Score"] <= away && home > away ||
    hud["Mercy On"] === 1 && last.Inning < 9 && hud["Home Score"] - away < 10 && home - away >= 10;
  check(score(away) && score(home) && score(hud["Home Score"]) && away === hud["Away Score"] &&
    (delta === 0 || (last["Half Inning"] === 1 && passes &&
      delta > 0 && delta <= 4 && last.RBI === delta)), "Review the final score and last play.");
}

function sideResult(label, side, report, hud, officialStart) {
  // setPortOfEachPlayer assigns CPU port 5 when P1 uses port 0.
  const expectedPort = side.player === "CPU" && report["Loaded from HUD"] === 1 ? 5 : side.port;
  check(typeof side.player === "string" && side.player.trim() && side.player === hud[label+" Player"] &&
    side.player === report[label+" Player"] && Number.isInteger(side.port) &&
    (side.port >= 0 && side.port < 4 ? side.player !== "CPU" :
      [4,5].includes(side.port) && report.Netplay === 0 && side.player === "CPU") &&
    expectedPort === hud[label+" Port"] && Array.isArray(side.players) && side.players.length === 9 &&
    new Set(side.players.map(p => p.fieldingPosition)).size === 9 &&
    side.players.filter(p => p.captain).length === 1, "Check the " + label + " lineup, player and port.");
  if (side.logo !== undefined) {
    check(Number.isInteger(side.logo) && stockLogos[side.logo] &&
      [hud,report].every(obj => obj[label+" Logo"] === stockLogos[side.logo]), "Check the " + label + " logo.");
  }
  const lines = side.players.map((p,i) => {
    const key = label+" Roster "+i;
    const stats = report["Character Game Stats"][key];
    check([hud[key],stats].every(row=>row?.Superstar===Number(p.superstar)),
      "Superstar mismatch at " + key + ". Check the actual game before recording this result.");
    check(slot(p.fieldingPosition) && Number.isInteger(p.sourceCharId) && p.character &&
      stockCharacters[p.sourceCharId] === p.character && stockHands.includes(p.battingHand) &&
      stockHands.includes(p.fieldingHand) && typeof p.captain === "boolean" &&
      typeof p.superstar === "boolean" && [hud[key],stats].every(row =>
        row?.RosterID === i && row.Team === (label === "Away" ? "0" : "1") &&
        row.CharID === p.character && row.Captain === Number(p.captain) &&
        row["Batting Hand"] === p.battingHand &&
        row["Fielding Hand"] === p.fieldingHand), "Check the confirmed player at " + key + ".");
    const bat = stats["Offensive Stats"], arm = stats["Defensive Stats"];
    check(bat && arm && [bat["At Bats"],bat.Hits,bat.Homeruns,bat.RBI,bat["Walks (4 Balls)"],
      arm["Pitches Thrown"],arm["Outs Pitched"],arm.Strikeouts].every(score) &&
      bat.Homeruns<=bat.Hits && bat.Hits<=bat["At Bats"], "Check the reported stats for " + key + ".");
    if (officialStart && p.superstar) check(hud[key]["Fielding Position"]!=="P","A Superstar cannot pitch.");
    return {teamId:side.teamId,id:p.playerId,name:p.displayName,number:p.number,
      ab:bat["At Bats"],hits:bat.Hits,hr:bat.Homeruns,rbi:bat.RBI,walks:bat["Walks (4 Balls)"],
      pitches:arm["Pitches Thrown"],outs:arm["Outs Pitched"],strikeouts:arm.Strikeouts};
  });
  return {score:report[label+" Score"],lines};
}

function pitchingOrder(lineup,events,lines) {
  const pitching={[lineup.home.teamId]:[],[lineup.away.teamId]:[]};
  const appearances=new Map();
  for (const e of events) {
    const team=e["Half Inning"]===0 ? lineup.home : lineup.away;
    const playerId=team.players[e["Pitcher Roster Loc"]].playerId;
    const order=pitching[team.teamId];
    if (order.at(-1)?.playerId!==playerId) {
      const stint={playerId,firstEvent:e["Event Num"],pitches:0};
      order.push(stint);
      if (!appearances.has(playerId)) appearances.set(playerId,[]);
      appearances.get(playerId).push(stint);
    }
    // Pickoffs can identify the pitcher without counting as a pitch.
    if (Object.hasOwn(e,"Pitch")) {
      check(e.Pitch && typeof e.Pitch==="object" && !Array.isArray(e.Pitch),"Check the recorded pitch.");
      order.at(-1).pitches++;
    }
  }
  for (const line of lines) {
    const stints=appearances.get(line.id) ?? [];
    check(line.pitches===stints.reduce((n,s)=>n+s.pitches,0) &&
      (stints.length || (!line.outs && !line.strikeouts)), "Pitching totals differ from the recorded plays for "+line.name+".");
    // Event outs can disagree with Rio's credited outs. Never split one total across re-entries.
    if (stints.length===1) stints[0].outs=line.outs;
  }
  return pitching;
}

export function readStockEvidence(game, {report,hud}, book) {
  const lineup = game?.lineup;
  check(game && !game.result && lineup?.format === "mssb-stock-lineup-v1" &&
    lineup.confirmed === true && (!book || lineup.bookId === book.id) && lineup.gameId === game.id &&
    (lineup.away?.port === 0) !== (lineup.home?.port === 0) &&
    lineup.away?.player !== lineup.home?.player &&
    [game.away,game.home].every(id => id === lineup.away?.teamId || id === lineup.home?.teamId),
    "Choose an unplayed game with a confirmed stock lineup.");
  checkRioVersion(lineup,hud,"final HUD");
  checkRioVersion(lineup,report,"final report");
  const {tagSetId,rehearsal,stadium} = lineup;
  const fresh=Object.hasOwn(lineup,"startMethod");
  check(!fresh || (newGameMethods.includes(lineup.startMethod) && game.seriesId),"Check the start method.");
  if (game.seriesId) {
    validateLineup(lineup);
    if (!fresh) ensureBootSupported(lineup);
    check(game.away===lineup.away.teamId && game.home===lineup.home.teamId &&
      hud?.["Loaded from HUD"]===Number(!fresh),"Check the start method and scheduled sides.");
    check(report?.GameID!==lineup.startGameId,"Choose a live game, not the starting file.");
    if (fresh || !rehearsal || report?.Netplay!==0 || game.liveId!==undefined) {
      check(game.liveId,
        "Link the live decoded HUD at the start before importing this result.");
    }
    if (game.liveId || game.pack) checkPack(lineup,game.pack);
  }
  if (game.liveId) check(game.liveId===report?.GameID,"This result belongs to a different live game.");
  check(typeof rehearsal === "boolean" && Number.isSafeInteger(tagSetId) &&
    (rehearsal ? tagSetId === -1 && [0,1].includes(report?.Netplay) :
      tagSetId > 0 && report?.Netplay === 1 && lineup.away.player && lineup.home.player &&
      lineup.away.player !== lineup.home.player) &&
    typeof stadium === "string" && stadium.trim() && [hud,report].every(obj =>
      obj.TagSetID === tagSetId && obj.StadiumID === stadium &&
      obj["Innings Selected"] === 9 && [0,1].includes(obj["Loaded from HUD"])) &&
    report["Loaded from HUD"] === hud["Loaded from HUD"], "Check the mode, stadium and nine innings.");
  for (const [field,key] of [["starSkills","Star Skills On"],["mercy","Mercy On"]]) {
    if (lineup[field] !== undefined)
      check(typeof lineup[field] === "boolean" && hud[key] === Number(lineup[field]), "Check " + key + ".");
  }
  check(typeof report.GameID === "string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(report.GameID) &&
    report.GameID === hud.GameID && (lineup.rioGameId === undefined || lineup.rioGameId === report.GameID),
    "Use matching final Rio game IDs.");
  check(Object.keys(report["Character Game Stats"] ?? {}).length === 18, "Check all 18 roster rows.");
  const byId=checkPlayerIds(lineup,hud,"final HUD");
  check(byId===checkPlayerIds(lineup,report["Character Game Stats"],"final report"),
    "Only one of the two files has player IDs. Use the final HUD and the report of the same game.");
  checkFinish(report,hud);
  if (game.seriesId) checkOpening(lineup,report.Events[0]);
  const sides = new Map([
    [lineup.away.teamId, sideResult("Away",lineup.away,report,hud,fresh && !rehearsal)],
    [lineup.home.teamId, sideResult("Home",lineup.home,report,hud,fresh && !rehearsal)]
  ]);
  const away = sides.get(game.away), home = sides.get(game.home);
  const result = {stock:true,rehearsal,matchedBy:byId ? "playerId" : "battingOrder",gameId:report.GameID,away:away.score,home:home.score,
    lines:[...away.lines,...home.lines]};
  const recorded={...game,result};
  if (game.seriesId) {
    recorded.pitching=pitchingOrder(lineup,report.Events,result.lines);
    if (!rehearsal) for (const id of [game.away,game.home]) {
      const {errors}=reviewPitching(recorded,id,book?.games);
      check(!errors.length,errors.join(" "));
    }
  }
  return recorded;
}

/** Callers must check the evidence from both sides first. Use recordStockGame for one local report. */
export function recordEvidence(book, gameId, evidence, proof) {
  const game = book.games.find(g => g.id === gameId);
  const recorded = readStockEvidence(game,evidence,book);
  if (proof) Object.assign(recorded.result,{loadedFromHud:evidence.report["Loaded from HUD"]===1,proof});
  return validateBook({...book,games:book.games.map(g => g === game ? recorded : g)});
}

export function recordStockGame(book, gameId, evidence) {
  const game = book.games.find(g => g.id === gameId);
  check(!game?.seriesId || !needsProof(game.lineup),
    "One report cannot record an official Fast Reset game. Compare the results from both streamers.");
  return recordEvidence(book,gameId,evidence);
}
