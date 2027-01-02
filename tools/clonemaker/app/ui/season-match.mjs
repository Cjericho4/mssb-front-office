import {checkFileVersion,enroll,newId,uuid} from "./league.mjs";
import {captainSlots,moveBatter,swapFieldPosition} from "./rio-roster.mjs";
import {club,createSeason,lockSeason,ownersAt,saveClub,setReserve,setVenue,validateBook} from "./league-book.mjs";
import {addSeries,checkSeriesGame} from "./season-series.mjs";
import {stockCharacters,stockHands,checkPack} from "./stock-results.mjs";
import {quickMatchVersion,validateLineup} from "./stock-hud.mjs";
import {checkCreditRecord} from "./season-credit.mjs";

export const sides=["away","home"];
function check(ok,reason) {
  if (!ok) throw Error(reason);
}

export function registerClub(book,{name,code,rio,primary,secondary,kind,stadium,players}) {
  check(book.allStar && !book.locked && players.length===10,"Enter ten players before locking the draft.");
  const rows=players.map(({source,label,number},i)=>{
    check(Number.isInteger(source) && stockCharacters[source],"Choose a character for spot "+(i+1)+".");
    return {source,pos:i%9,captain:false,star:false,...(label?.trim() ? {label:label.trim()} : {}),
      ...(number?.trim() ? {number:number.trim()} : {})};
  });
  const first=rows.slice(0,9).find(r=>captainSlots.has(r.source));
  if (first) first.captain=true;
  const t=enroll({player:rio.trim(),rows:rows.slice(0,9)},
    {displayName:name.trim(),abbreviation:code.trim().toUpperCase(),uniformId:"standard",primaryColor:primary,secondaryColor:secondary});
  const id=t.league.teamId;
  let next=setReserve(saveClub(book,t),id,{...rows[9],playerId:newId()});
  next=setVenue(next,id,kind,stadium);
  const hands={...next.hands};
  [...t.rows,next.reserves[id]].forEach(({playerId},i)=>{
    const {bat=0,field=0}=players[i];
    hands[playerId]={bat,field};
  });
  return validateBook({...next,hands});
}

export function sampleSeason() {
  let b=createSeason("Exhibition · two clubs",{allStar:true});
  for (const [name,code,rio,primary,secondary,stadium,sources,numbers,labels] of [
    ["Summit Pines","PIN","Summit","#115346","#bfe591","Mario Stadium",[2,3,2,39,2,1,40,5,6,14],
      [7,3,24,18,51,10,4,16,9,12],["Aspen","","Cedar","","Juniper"]],
    ["Harbor Lights","HBR","Harbor","#21488a","#ffc376","DK Jungle",[0,2,4,5,2,7,8,9,10,15],
      [34,19,26,29,63,14,30,1,8,40],["","Beacon","","","Jetty"]]
  ]) {
    b=registerClub(b,{name,code,rio,primary,secondary,kind:"fixed",stadium,
      players:sources.map((source,i)=>({source,number:String(numbers[i]),label:labels[i],field:i===2 || i===4 && code==="HBR" ? 1 : 0}))});
  }
  return addSeries(lockSeason(b),b.teams[1].league.teamId,b.teams[0].league.teamId,{week:1});
}

export function carrySeason(book,name) {
  const next=createSeason(name,{allStar:book.allStar});
  const venues=Object.fromEntries(Object.entries(book.venues).map(([id,v])=>[id,{...v,eligible:false,changed:false}]));
  return validateBook({...next,teams:book.teams,reserves:book.reserves,hands:book.hands,venues});
}

export function changePlayer(book,id,index,change) {
  const t=club(book,id);
  const team={...t,rows:t.rows.map(r=>({...r}))};
  const row=team.rows[index];
  check(row,"Choose an active batter.");
  if (change.position!==undefined) swapFieldPosition(team,index,change.position);
  if (change.order!==undefined) moveBatter(team,index,change.order);
  if (change.captain) team.rows.forEach(r=>{r.captain=r===row;});
  if (change.star!==undefined) row.star=change.star;
  return saveClub(book,team);
}

export function gameKey() {
  const [a,b]=crypto.getRandomValues(new Uint32Array(2));
  return ((a%0x100000)*0x100000000+b || 1).toString(16);
}

function sideOf(book,teamId,{port,logo,player}) {
  const team=club(book,teamId);
  const {abbreviation,displayName}=team.league;
  const players=team.rows.map(r=>{
    const hands=book.hands[r.playerId] ?? {field:0,bat:0};
    const character=stockCharacters[r.source];
    check(!Object.keys(r.stats || {}).length,"Stock Rio uses native character stats. Remove custom stat overrides before locking this season.");
    return {playerId:r.playerId,displayName:r.label || character,number:r.number || "",sourceCharId:r.source,character,
      battingHand:stockHands[hands.bat],fieldingHand:stockHands[hands.field],fieldingPosition:r.pos,
      captain:r.captain,superstar:r.star};
  });
  return {teamId,abbreviation,displayName,player,port,logo,players};
}

export function makeLineup(book,game,settings) {
  check(book.locked && book.allStar && book.games.includes(game) && !game.result,"Choose an unplayed series game.");
  const {tagSetId,rehearsal,starSkills,mercy,stadium,agreed}=settings;
  // currentLineup passes a saved lineup as the settings. A matchup for the private test build stays one.
  const version=settings.startMethod==="rosters" ? settings.version ?? quickMatchVersion : "2.3.0";
  const lineup={format:"mssb-stock-lineup-v1",bookId:book.id,gameId:game.id,version,confirmed:true,
    tagSetId,stadium,rehearsal,starSkills,mercy,startGameId:gameKey(),agreed:Boolean(agreed),
    away:sideOf(book,game.away,settings.away),home:sideOf(book,game.home,settings.home)};
  if (Object.hasOwn(settings,"startMethod")) lineup.startMethod=settings.startMethod;
  const checks=checkSeriesGame(book,game.id,lineup);
  check(!checks.errors.length,checks.errors.join(" "));
  validateLineup(lineup);
  return {lineup,warnings:checks.warnings};
}

export function validateSnapshot(lineup) {
  validateLineup(lineup);
  const text=s=>typeof s==="string" && s.length<=64 && s===s.trim() && s.length && !/\p{Cc}/u.test(s);
  check(uuid.test(lineup.bookId) && uuid.test(lineup.gameId) && typeof lineup.agreed==="boolean",
    "Check the season and game IDs.");
  for (const key of sides) {
    const side=lineup[key];
    check(uuid.test(side.teamId) && text(side.displayName) && /^[A-Z0-9]{2,5}$/.test(side.abbreviation) &&
      side.players.every(p=>uuid.test(p.playerId) && text(p.displayName) && typeof p.number==="string" &&
        /^\d{0,3}$/.test(p.number) && (!p.captain || captainSlots.has(p.sourceCharId)) && !(p.superstar && p.fieldingPosition===0)),
      "Check the "+key+" roster, captain and pitcher.");
  }
  return lineup;
}

export function checkMatchup(doc) {
  checkFileVersion(doc,"Open matchup");
  check(doc?.format==="mssb-stock-matchup-v1" && Object.keys(doc).length===(doc.lineup?.startMethod==="rosters" ? 3 : 4),
    "Open Matchup.json from a Front Office export.");
  validateSnapshot(doc.lineup);
  checkPack(doc.lineup,doc);
  return doc;
}

export function currentLineup(book,game) {
  const locked=game.lineup;
  check(locked && locked.bookId===book.id && locked.gameId===game.id,"Confirm this matchup again.");
  const {lineup}=makeLineup(book,game,locked);
  const same=(a,b)=>typeof a==="object" && a && b && typeof b==="object" ?
    Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k])) : a===b;
  check(same({...lineup,startGameId:locked.startGameId},locked),
    "The clubs changed. To use the new lineup, confirm this game again. Keep the original for a game already played.");
  return locked;
}

export function saveSnapshot(book,game,lineup) {
  validateSnapshot(lineup);
  check(!game.result && book.games.includes(game),"A completed game cannot be edited.");
  check(!game.liveId,"A live game is linked. Keep its confirmed lineup.");
  const result={...game,lineup,tradeCount:book.trades.length};
  delete result.pack;
  const next=validateBook({...book,games:book.games.map(g=>g===game ? result : g)});
  currentLineup(next,result);
  return next;
}

export function validateSnapshots(book) {
  const observed=new Set(),credits=new Set();
  const ownership=new Map();
  for (const g of book.games) {
    if (g.liveId!==undefined) {
      check(g.lineup && g.pack && typeof g.liveId==="string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(g.liveId) &&
        !observed.has(g.liveId) && g.liveId!==g.lineup.startGameId && (!g.result || g.result.gameId===g.liveId),
        "Check the recorded live Rio game ID.");
      observed.add(g.liveId);
    }
    if (!g.lineup) {
      check(!g.pack && !g.result?.stock && !(g.seriesId && g.result),"A series or stock result needs its original lineup.");
      continue;
    }
    const l=validateSnapshot(g.lineup);
    check(g.seriesId && l.bookId===book.id && l.gameId===g.id && sides.every(s=>l[s].teamId===g[s]),
      "A confirmed lineup belongs to a different game.");
    if (g.pack) checkPack(l,g.pack);
    check(Number.isSafeInteger(g.tradeCount) && g.tradeCount>=0 && g.tradeCount<=book.trades.length,
      "Check the roster date for this matchup.");
    if (!ownership.has(g.tradeCount)) ownership.set(g.tradeCount,ownersAt(book,g.tradeCount));
    const owners=ownership.get(g.tradeCount);
    const players=sides.flatMap(s=>l[s].players);
    check(sides.every(s=>l[s].players.every(p=>owners.get(p.playerId)===g[s] &&
      book.draft.some(d=>d.playerId===p.playerId && d.source===p.sourceCharId))),
      "Check the drafted character and original owner for each matchup player.");
    if (g.result) check(g.result.stock && g.result.rehearsal===l.rehearsal && ((l.rehearsal && !l.startMethod) || g.liveId) &&
      g.result.lines.every((p,i)=>p.id===players[i].playerId && p.name===players[i].displayName &&
        p.number===players[i].number),"Result lines differ from the original matchup.");
    if (g.result) checkCreditRecord(g,credits);
  }
  return book;
}
