// Works out the answers of the API from the published season. index.mjs keeps each finished answer in the
// database until the next publish. Standings, totals and roster files come from the app's own functions.
import {characters,rioRoster,seriesStandings,standings,totals} from "./app-rules.mjs";

const stats=["games","ab","hits","hr","rbi","walks","outs","strikeouts"];
const pickStats=row=>Object.fromEntries(stats.map(key=>[key,row?.[key] ?? 0]));

/** The public copy in the shape that the app's functions expect. */
function asBook(s) {
  const source=n=>({playerId:s.players[n].id,source:s.players[n].charId,label:s.players[n].name,number:s.players[n].number});
  return {
    allStar:s.series,
    teams:s.clubs.map(c=>({league:{teamId:c.id,displayName:c.name,abbreviation:c.code},
      rows:c.lineup.map(r=>r===null ? {source:null} : {...source(r.player),pos:r.fieldingPos,captain:r.captain,star:r.superstar})})),
    reserves:Object.fromEntries(s.clubs.filter(c=>c.bench!==null).map(c=>[c.id,source(c.bench)])),
    hands:Object.fromEntries(s.players.filter(p=>p.battingHand!==null).map(p=>[p.id,{bat:p.battingHand,field:p.fieldingHand}])),
    games:s.games.map(g=>({id:g.id,away:g.away,home:g.home,seriesId:g.seriesId,playoff:g.playoff,
      ...(g.result ? {result:{away:g.result.away,home:g.result.home,
        lines:g.result.lines.map(([player,number,name,ab,hits,hr,rbi,walks,outs,strikeouts],i)=>
          ({id:s.players[player].id,teamId:i<9 ? g.away : g.home,number,name,ab,hits,hr,rbi,walks,outs,strikeouts}))}} : {})}))
  };
}

function table(s,book) {
  if (s.series) return {rule:"series",rows:seriesStandings(book).map(r=>({club:r.team.teamId,rank:r.rank,tied:r.tied,
    wins:r.wins,losses:r.losses,ties:r.ties,runs:r.scored,allowed:r.allowed,
    differential:r.differential,headToHead:r.headToHead}))};
  return {rule:"simple",rows:standings(book).map((r,i)=>({club:r.team.teamId,rank:i+1,tied:false,
    wins:r.wins,losses:r.losses,ties:r.ties,runs:r.scored,allowed:r.allowed,
    differential:r.scored-r.allowed,headToHead:null}))};
}

/**
 * Works out one answer. The path is the part of the address after /api/v1/seasons/<season>/
 * Returns null if the season has nothing at this path.
 */
export function buildPage(s,path) {
  const [kind,key]=path.split(/[/.]/);
  const club=s.clubs.find(c=>c.id===key), player=s.players.findIndex(p=>p.id===key);
  if (kind==="clubs" && !club || kind==="rosters" && !club || kind==="players" && player<0) return null;
  const book=asBook(s);
  if (kind==="rosters") return rioRoster(book,key);

  const home=new Map();
  for (const c of s.clubs) {
    for (const spot of c.lineup) if (spot) home.set(s.players[spot.player].id,c.id);
    if (c.bench!==null) home.set(s.players[c.bench].id,c.id);
  }
  const people=new Map(s.players.map(p=>[p.id,{id:p.id,name:p.name,number:p.number,
    charId:p.charId,charName:p.charId===null ? null : characters[p.charId],club:home.get(p.id) ?? null,rio:p.rio ?? null}]));
  const clubs=s.clubs.map(c=>({id:c.id,name:c.name,code:c.code,primary:c.primary,secondary:c.secondary,
    stadium:c.stadium,rio:c.rio ?? null,...(c.rioName ? {rioName:c.rioName} : {})}));
  if (kind==="manifest") return {rio:s.rio,
    clubs:clubs.map(c=>({id:c.id,name:c.name,code:c.code,rio:c.rio,roster:"rosters/"+c.id+".json"})),uniforms:[]};

  const trades=which=>s.trades.filter(t=>t.some(which)).map(t=>t.map(m=>m.stadium ? m :
    {player:s.players[m.player].id,name:s.players[m.player].name,from:m.from,to:m.to}));
  const games=which=>s.games.filter(which).map(({result,...g})=>({...g,
    ...(result ? {result:{away:result.away,home:result.home,...(result.stadium ? {stadium:result.stadium} : {})}} : {})}));

  if (kind==="players") {
    const p=s.players[player], log=[], played=[];
    for (const [n,g] of s.games.entries()) {
      const i=g.result?.lines.findIndex(line=>line[0]===player) ?? -1;
      if (i<0) continue;
      const away=i<9, [,number,name,ab,hits,hr,rbi,walks,outs,strikeouts]=g.result.lines[i];
      const own=away ? g.away : g.home;
      if (!played.includes(own)) played.push(own);
      log.push({game:g.id,round:g.round,club:own,opponent:away ? g.home : g.away,home:!away,
        runs:away ? g.result.away : g.result.home,allowed:away ? g.result.home : g.result.away,
        number,name,ab,hits,hr,rbi,walks,outs,strikeouts});
      // Only this player's lines are needed below.
      book.games[n].result.lines=[book.games[n].result.lines[i]];
    }
    const mine={games:book.games.filter(g=>g.result?.lines.length===1)};
    return {player:{...people.get(p.id),battingHand:p.battingHand,fieldingHand:p.fieldingHand},
      totals:pickStats(totals(mine)[0]), byClub:played.map(id=>({club:id,...pickStats(totals(mine,id)[0])})),
      log, clubs, trades:trades(m=>m.player===player)};
  }

  const standing=table(s,book);
  if (kind==="clubs") {
    const rows=totals({games:book.games.filter(g=>g.away===key || g.home===key)},key);
    const here=new Map(rows.map(r=>[r.id,r]));
    const spot=(n,more)=>{
      const p=s.players[n];
      return {...people.get(p.id),battingHand:p.battingHand,fieldingHand:p.fieldingHand,...more,stats:pickStats(here.get(p.id))};
    };
    return {
      club:clubs.find(c=>c.id===key), standing:standing.rows.find(r=>r.club===key), rule:standing.rule,
      lineup:club.lineup.map((r,i)=>r && spot(r.player,{battingOrder:i,fieldingPos:r.fieldingPos,captain:r.captain,superstar:r.superstar})),
      bench:club.bench===null ? null : spot(club.bench),
      // Played for this club, and plays somewhere else now.
      former:rows.filter(r=>home.get(r.id)!==key).map(r=>({...people.get(r.id),stats:pickStats(r)})),
      clubs, games:games(g=>g.away===key || g.home===key), trades:trades(m=>m.from===key || m.to===key)
    };
  }

  const all=totals(book), counted=new Set(all.map(r=>r.id));
  return {rio:s.rio,standings:standing,clubs,games:games(()=>true),trades:trades(()=>true),
    players:[...all.map(r=>({...people.get(r.id),...pickStats(r)})),
      ...s.players.filter(p=>!counted.has(p.id)).map(p=>({...people.get(p.id),...pickStats()}))]};
}

/** What a newer copy must still contain. Used to notice an old backup. */
export const progress=s=>({results:s.games.filter(g=>g.result).map(g=>g.id),trades:s.trades.length});
