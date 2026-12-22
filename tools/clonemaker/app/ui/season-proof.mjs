import {checkMatchup,sides,validateSnapshots} from "./season-match.mjs";
import {checkLiveStart,linkGame} from "./season-live.mjs";
import {checkPack,readStockEvidence,recordStockGame} from "./stock-results.mjs";
import {positions} from "./rio-roster.mjs";
import {validateBook} from "./league-book.mjs";

const format="mssb-private-result-v1";
const maxEvents=8192;
const common=["Version","GameID","StadiumID","Away Logo","Home Logo","Away Player","Home Player"];
const settings=["Innings Selected","Loaded from HUD","Away Score","Home Score"];
const location=["Inning","Half Inning","Batter Roster Loc","Pitcher Roster Loc"];
const rows=["Away","Home"].flatMap(label=>Array.from({length:9},(_,i)=>label+" Roster "+i));

function check(ok,message) {
  if (!ok) throw Error(message);
}

function object(value) {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Object.getPrototypeOf(value)===Object.prototype,"Choose complete decoded game data.");
  return value;
}

function fields(source,strings,numbers) {
  const result={};
  object(source);
  for (const key of strings) {
    const value=source[key];
    check(typeof value==="string" && value.length>0 && value.length<=64 && !/\p{Cc}/u.test(value),
      "Check the decoded "+key+".");
    result[key]=value;
  }
  for (const key of numbers) {
    const value=source[key];
    check(Number.isInteger(value) && value>=0 && value<=65535,"Check the decoded "+key+".");
    result[key]=value;
  }
  return result;
}

function gameData(source) {
  const result=fields(source,common,settings);
  check(Number.isSafeInteger(source.TagSetID),"Check the game mode.");
  result.TagSetID=source.TagSetID;
  return result;
}

function player(row) {
  return fields(row,["Team","CharID","Batting Hand","Fielding Hand"],["RosterID","Captain","Superstar"]);
}

function frame(hud) {
  const result={...gameData(hud),...fields(hud,["Event Num"],
    [...location,"Away Port","Home Port","Mercy On","Star Skills On"])};
  for (const key of rows) {
    const row=hud[key];
    check(positions.includes(row?.["Fielding Position"]),"Check the fielding position at "+key+".");
    result[key]={...player(row),"Fielding Position":row["Fielding Position"]};
  }
  return result;
}

export function cleanOpening(lineup,hud) {
  const opening=frame(hud);
  checkLiveStart(lineup,opening);
  return opening;
}

function gameReport(report) {
  const result={...gameData(report),...fields(report,["Quitter Team"],["Netplay","Innings Played"])};
  const stats=object(report["Character Game Stats"]);
  check(Object.keys(stats).length===18,"Check all 18 reported players.");
  result["Character Game Stats"]=Object.fromEntries(rows.map(key=>{
    const row=stats[key];
    return [key,{...player(row),
      "Offensive Stats":fields(row["Offensive Stats"],[],["At Bats","Hits","Homeruns","RBI","Walks (4 Balls)"]),
      "Defensive Stats":fields(row["Defensive Stats"],[],["Pitches Thrown","Outs Pitched","Strikeouts"])}];
  }));
  const events=report.Events;
  check(Array.isArray(events) && events.length>0 && events.length<=maxEvents,"Check the number of plays in this report.");
  result.Events=Array.from(events,(e,i)=>{
    const keys=["Event Num",...location,"Away Score","Home Score"];
    if (i===events.length-1 && Object.hasOwn(object(e),"RBI")) keys.push("RBI");
    const play=fields(e,[],keys);
    if (Object.hasOwn(e,"Pitch")) {
      object(e.Pitch);
      play.Pitch={};
    }
    return play;
  });
  return result;
}

function evidence(lineup,pack,side,opening,{hud,report}) {
  const key=checkPack(lineup,pack);
  const {bookId,gameId}=lineup;
  check(sides.includes(side) && lineup[side].player!=="CPU","Choose the human side that supplied this result.");
  return {format,side,bookId,gameId,packSha256:pack.packSha256,[key]:pack[key],
    opening:cleanOpening(lineup,opening),hud:frame(hud),report:gameReport(report)};
}

export function makeProof(matchup,side,opening,files) {
  const {lineup}=checkMatchup(matchup);
  const doc=evidence(lineup,matchup,side,opening,files);
  readStockEvidence({id:lineup.gameId,seriesId:true,lineup,away:lineup.away.teamId,home:lineup.home.teamId,
    liveId:doc.opening.GameID,pack:matchup},doc);
  return doc;
}

// Recurse only through the bounded projection, never through unrecognized input.
function same(expected,value) {
  if (typeof expected!=="object") return value===expected;
  if (Array.isArray(expected)) {
    if (!Array.isArray(value) || value.length!==expected.length) return false;
  } else object(value);
  const keys=Object.keys(expected);
  return keys.length===Object.keys(value).length && keys.every(k=>Object.hasOwn(value,k) && same(expected[k],value[k]));
}

export function reconcileProofs(book,game,docs) {
  check(book.games.includes(game) && !game.result && game.pack && game.lineup,"Choose an unplayed, built matchup.");
  validateSnapshots(validateBook(book));
  const {lineup}=game;
  const human=sides.filter(side=>lineup[side].player!=="CPU");
  check(Array.isArray(docs) && docs.length===human.length &&
    human.every(side=>docs.some(doc=>doc?.side===side)),"Use one result from each human side.");
  const proofs=Array.from(docs,doc=>{
    const projected=evidence(lineup,game.pack,doc.side,doc.opening,doc);
    check(same(projected,doc),"Check the result format, matchup IDs, fingerprints and unexpected fields.");
    return projected;
  });
  const first=proofs[0];
  if (proofs.length===2) check(same({...first,side:proofs[1].side},proofs[1]),
    "The two results disagree. Review both complete games before recording.");
  check(!game.liveId || game.liveId===first.opening.GameID,"This result belongs to a different linked game.");
  const linked=game.liveId ? book : linkGame(book,game,first.opening);
  return validateSnapshots(recordStockGame(linked,game.id,first));
}
