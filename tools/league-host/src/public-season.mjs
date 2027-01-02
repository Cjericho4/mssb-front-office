// Turns a season backup into the copy that everybody may see.
// This is an allow-list: every value below is picked by name. A new field in a backup stays private
// until somebody adds it here and in check.mjs.
import {characters} from "./app-rules.mjs";

export const publicFormat="mssb-league-public-v1";
export const lineFields=Object.freeze(["player","number","name","ab","hits","hr","rbi","walks","outs","strikeouts"]);
const backupFormat="mssb-league-season-v2";
const sides=["away","home"];

// Practice never counts and is never shown. A practice game in a series is a game that is still to play.
const practice=g=>Boolean(g.result ? g.result.rehearsal : g.lineup?.rehearsal);
const counted=g=>Boolean(g.result) && !practice(g);

/**
 * @param book     a season backup from Front Office
 * @param options  rioNames: show Rio usernames (off). rioVersion and gameMode: for players who join before the first game.
 * Rio's own numbers for clubs and players ("rio") are allowed by check.mjs. No backup has them yet, so none are written here.
 */
export function publicSeason(book,{rioNames=false,rioVersion,gameMode}={}) {
  if (book?.format!==backupFormat) throw Error(typeof book?.format==="string" && book.format.startsWith("mssb-league-season-v")
    ? "This backup has another season format. Open it in Front Office, save a new backup and publish that one."
    : "Choose a season backup from Front Office.");

  const players=[],index=new Map(),seen=new Map();
  const add=(id,player)=>{
    if (!index.has(id)) index.set(id,players.push({id,...player})-1);
    return index.get(id);
  };
  for (const g of book.games) if (counted(g) && g.lineup)
    for (const side of sides) for (const p of g.lineup[side].players) seen.set(p.playerId,p.sourceCharId);

  const person=r=>add(r.playerId,{
    name:r.label?.trim() || characters[r.source], number:r.number ?? "", charId:r.source,
    battingHand:book.hands[r.playerId]?.bat ?? 0, fieldingHand:book.hands[r.playerId]?.field ?? 0
  });
  const clubs=book.teams.map(t=>{
    const {teamId,displayName,abbreviation,primaryColor,secondaryColor}=t.league;
    const reserve=book.reserves[teamId], venue=book.venues[teamId];
    return {
      id:teamId, name:displayName, code:abbreviation, primary:primaryColor, secondary:secondaryColor,
      ...(rioNames && t.player ? {rioName:t.player} : {}),
      stadium:venue ? {kind:venue.kind,...(venue.kind==="flex" ? {} : {name:venue.stadium})} : null,
      lineup:t.rows.map(r=>r.source===null ? null :
        {player:person(r),fieldingPos:r.pos,captain:Boolean(r.captain),superstar:Boolean(r.star)}),
      bench:reserve && reserve.source!==null ? person(reserve) : null
    };
  });

  const games=book.games.filter(g=>g.seriesId || !practice(g)).map(g=>({
    id:g.id, round:g.round, away:g.away, home:g.home,
    ...(g.seriesId ? {seriesId:g.seriesId,week:g.week,game:g.gameNumber,of:g.seriesLength,playoff:g.playoff,
      host:g.host,stadiumOwner:g.venueTeam} : {}),
    ...(counted(g) ? {result:{
      away:g.result.away, home:g.result.home,
      ...(g.lineup ? {stadium:g.lineup.stadium} : {}),
      lines:g.result.lines.map(p=>[
        // Somebody who left the league before the draft was locked is only known from the game.
        add(p.id,{name:p.name,number:p.number,charId:seen.get(p.id) ?? null,battingHand:null,fieldingHand:null}),
        p.number, p.name, p.ab, p.hits, p.hr, p.rbi, p.walks, p.outs, p.strikeouts])
    }} : {})
  }));

  // Only trades that happened. Open and refused agreements live in "proposals" and are never read here.
  const trades=book.trades.map(t=>(t.moves ?? [
    {playerId:t.playerId,from:t.from,to:t.to},
    ...(t.returnId===null ? [] : [{playerId:t.returnId,from:t.to,to:t.from}])
  ]).filter(m=>m.stadium || index.has(m.playerId)).map(m=>m.stadium
    ? {stadium:true,from:m.from,to:m.to} : {player:index.get(m.playerId),from:m.from,to:m.to}));

  const last=book.games.findLast(g=>g.lineup && !g.lineup.rehearsal)?.lineup;
  return {
    format:publicFormat, id:book.id, name:book.name, series:book.allStar===true,
    rio:{version:rioVersion ?? last?.version ?? null, tag_set_id:gameMode ?? last?.tagSetId ?? null},
    lineFields:[...lineFields], clubs, players, games, trades:trades.filter(t=>t.length)
  };
}
