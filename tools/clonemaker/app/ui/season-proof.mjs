import {checkMatchup,sides,validateSnapshots} from "./season-match.mjs";
import {checkLiveStart,linkGame} from "./season-live.mjs";
import {checkPack,checkPlayerIds,readStockEvidence,recordEvidence} from "./stock-results.mjs";
import {positions} from "./rio-roster.mjs";
import {validateBook} from "./league-book.mjs";
import {newId,uuid} from "./league.mjs";
import {checkRioVersion} from "./rio-versions.mjs";
import {checkStartingFile,creditFormat,finishOf,freshOpening,needsProof} from "./season-credit.mjs";
import {encodeRio,sha256} from "./sha256.mjs";

const format="mssb-private-result-v1";
// Official Fast Reset games: adds the full opening, the last outs and one ID per captured opening.
const provenFormat="mssb-private-result-v2";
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
  const result=fields(row,["Team","CharID","Batting Hand","Fielding Hand"],["RosterID","Captain","Superstar"]);
  // Released Rio versions have no player IDs. If the key is there, its value must be one, and it must reach every check.
  if (Object.hasOwn(row,"Player ID")) {
    const id=row["Player ID"];
    check(typeof id==="string" && uuid.test(id.toLowerCase()),"Check the decoded Player ID of "+row.CharID+", batter "+(row.RosterID+1)+" of team "+(row.Team==="0" ? "away" : "home")+". Compare the original Rio files.");
    result["Player ID"]=id.toLowerCase();
  }
  return result;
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
  if (needsProof(lineup)) {
    const {rows:stats,...start}=freshOpening(hud);
    Object.assign(opening,start);
    for (const key of rows) Object.assign(opening[key],stats[key]);
  }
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

function evidence(lineup,pack,side,opening,{hud,report},capture) {
  const key=checkPack(lineup,pack);
  const {bookId,gameId}=lineup;
  check(sides.includes(side) && lineup[side].player!=="CPU","Choose the human side that supplied this result.");
  for (const [data,file] of [[opening,"opening HUD"],[hud,"final HUD"],[report,"final report"]])
    checkRioVersion(lineup,data,file+" from the "+side+" side");
  const doc={format,side,bookId,gameId,...(pack.packSha256 ? {packSha256:pack.packSha256} : {}),[key]:pack[key],
    opening:cleanOpening(lineup,opening),hud:frame(hud),report:gameReport(report)};
  const ids=[[doc.opening,"opening HUD"],[doc.hud,"final HUD"],[doc.report["Character Game Stats"],"final report"]]
    .map(([rows,file])=>checkPlayerIds(lineup,rows,file));
  check(ids.every(found=>found===ids[0]),
    "Only some of the opening, the final HUD and the report have player IDs. Use three files of the same game.");
  if (!needsProof(lineup)) return doc;
  check(typeof capture==="string" && uuid.test(capture),"Check the capture ID in this result.");
  checkStartingFile(lineup,pack);
  Object.assign(doc.hud,fields(hud,[],["Outs","Num Outs During Play"]));
  return {...doc,format:provenFormat,capture};
}

/** Pass the ID that was saved with the opening. The two results of one game need different captures. */
export function makeProof(matchup,side,opening,files,capture=newId()) {
  const {lineup}=checkMatchup(matchup);
  const doc=evidence(lineup,matchup,side,opening,files,capture);
  readStockEvidence({id:lineup.gameId,seriesId:true,lineup,away:lineup.away.teamId,home:lineup.home.teamId,
    liveId:doc.opening.GameID,pack:matchup},doc);
  if (needsProof(lineup)) finishOf(doc.hud,doc.report);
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

function agreed({lineup,pack},docs) {
  const human=sides.filter(side=>lineup[side].player!=="CPU");
  check(Array.isArray(docs) && docs.length===human.length &&
    human.every(side=>docs.some(doc=>doc?.side===side)),"Use one result from each human side.");
  const proven=needsProof(lineup);
  if (proven) check(docs.every(doc=>doc.format!==format),
    "This result comes from an older Front Office. It does not show the full opening, so an official game cannot use it.");
  const proofs=Array.from(docs,doc=>{
    const projected=evidence(lineup,pack,doc.side,doc.opening,doc,doc.capture);
    check(same(projected,doc),"Check the result format, matchup IDs, fingerprints and unexpected fields.");
    return projected;
  }).sort((a,b)=>sides.indexOf(a.side)-sides.indexOf(b.side));
  const [first,second]=proofs;
  if (proven) check(first.capture!==second.capture,
    "Both results come from the same captured opening. Each streamer must save a result on their own computer.");
  const shared={...first};
  delete shared.side;
  delete shared.capture;
  if (second) check(same({...shared,side:second.side,...(proven ? {capture:second.capture} : {})},second),
    "The two results disagree. Review both complete games before recording.");
  return {shared,captures:proofs.map(p=>p.capture)};
}

export function reconcileProofs(book,game,docs) {
  check(book.games.includes(game) && game.pack && game.lineup,"Choose an unplayed, built matchup.");
  check(!game.result,"This scheduled game already has a result. Choose an unplayed, built matchup.");
  validateSnapshots(validateBook(book));
  const {shared,captures}=agreed(game,docs);
  check(!game.liveId || game.liveId===shared.opening.GameID,"This result belongs to a different linked game.");
  const linked=game.liveId ? book : linkGame(book,game,shared.opening);
  const proof=needsProof(game.lineup) ? {creditId:newId(),captures,hudSha256:shared.hudSha256,packSha256:shared.packSha256,
    finish:finishOf(shared.hud,shared.report),evidenceSha256:sha256(encodeRio(shared))} : undefined;
  return validateSnapshots(recordEvidence(linked,game.id,shared,proof));
}

/** The statement for Stream Helper. The season keeps a digest only, so the organizer opens the same two results again. */
export function creditStatement(book,game,docs) {
  check(book.games.includes(game) && game.result,"Record this scheduled game first.");
  check(!game.result.rehearsal,"Practice games never earn credit.");
  check(needsProof(game.lineup),"This game started from the Rio menus or from rosters. Stream Helper can read its report without this file.");
  const {proof}=game.result;
  check(proof,"This result was recorded without the full opening evidence. It cannot earn credit.");
  validateSnapshots(validateBook(book));
  const {shared,captures}=agreed(game,docs);
  check(sha256(encodeRio(shared))===proof.evidenceSha256 && captures.every((id,i)=>id===proof.captures[i]),
    "These are not the two results that were recorded for this game.");
  // Stream Helper compares this report with its own fixed list of fields, which has no player IDs.
  const report=structuredClone(shared.report);
  for (const row of Object.values(report["Character Game Stats"])) delete row["Player ID"];
  return {format:creditFormat,creditId:proof.creditId,bookId:book.id,scheduledGameId:game.id,gameId:game.result.gameId,
    hudSha256:proof.hudSha256,packSha256:proof.packSha256,rehearsal:false,finish:proof.finish,report};
}
