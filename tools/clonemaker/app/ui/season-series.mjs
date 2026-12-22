import {captainSlots} from "./rio-roster.mjs";
import {newId} from "./league.mjs";
import {club,regularRotation,standings,stadiums,stadiumFor,validateBook} from "./league-book.mjs";

function check(ok,message) {
  if (!ok) throw Error(message);
}

function makeSeries(book,p1,p2,{playoff=false,games,week="Floating"}={}) {
  check(book.allStar && book.locked, "Lock the All-Star draft before scheduling.");
  check(club(book,p1) && club(book,p2) && p1 !== p2, "Select two different clubs.");
  check(typeof playoff === "boolean" && (week === "Floating" || Number.isInteger(week) && week > 0),
    "Choose a valid week or Floating.");
  if (playoff) {
    check(Array.isArray(games) && [3,5,7].includes(games.length), "Set all three, five or seven playoff games.");
  } else {
    check(games === undefined, "Use the regular three-game rotation.");
    games = regularRotation(p1,p2);
  }
  const seriesId=newId();
  return games.map(({away,home,host,venueTeam},i)=>{
    check(away !== home && [away,home,host,venueTeam].every(id=>id===p1 || id===p2),
      "Choose both clubs, a host and a stadium owner for game "+(i+1)+".");
    const label=playoff ? "Playoffs" : week === "Floating" ? week : "Week "+week;
    return {id:newId(),away,home,round:label+" · Game "+(i+1),seriesId,gameNumber:i+1,
      seriesLength:games.length,playoff,host,venueTeam,week};
  });
}

export function addSeries(book,p1,p2,options) {
  return validateBook({...book,games:[...book.games,...makeSeries(book,p1,p2,options)]});
}

export function scheduleSeason(book) {
  const order=book.teams.map(t=>t.league.teamId);
  check(order.length===14, "The full schedule requires 14 clubs.");
  check(!book.games.some(g=>g.seriesId && !g.playoff), "A regular season is already scheduled.");
  const games=book.games.slice();
  for (let round=0;round<13;round++) {
    const week=round===12 ? "Floating" : 1+Math.floor(round/2);
    for (let i=0;i<7;i++) {
      const pair=[order[i],order[13-i]];
      if (i===0 ? round%2 : i%2) pair.reverse();
      games.push(...makeSeries(book,...pair,{week}));
    }
    order.splice(1,0,order.pop());
  }
  return validateBook({...book,games});
}

const scored=g=>g.result && !g.result.rehearsal;
const won=(g,id)=>g.home===id ? g.result.home>g.result.away : g.result.away>g.result.home;
const sides=["away","home"];

export function seriesStandings(book) {
  const games=book.games.filter(g=>g.seriesId && !g.playoff && scored(g));
  const rows=standings({...book,games});
  const id=r=>r.team.teamId;

  for (const row of rows) {
    row.differential=games.reduce((sum,g)=>{
      const diff=Math.max(-10,Math.min(10,g.result.home-g.result.away));
      return sum+(g.home===id(row) ? diff : g.away===id(row) ? -diff : 0);
    },0);
    const group=rows.filter(r=>r.wins===row.wins);
    const opponents=group.filter(r=>r!==row).map(id);
    const mutual=games.filter(g=>g.home===id(row) ? opponents.includes(g.away) :
      g.away===id(row) && opponents.includes(g.home));
    const complete=opponents.every(other=>mutual.filter(g=>g.away===other || g.home===other).length===3);
    row.headToHead=opponents.length && complete ? mutual.filter(g=>won(g,id(row))).length : null;
  }
  for (const row of rows) if (rows.some(r=>r.wins===row.wins && r.headToHead===null)) row.headToHead=null;
  const compare=(a,b)=>b.wins-a.wins || b.headToHead-a.headToHead || b.differential-a.differential;
  rows.sort(compare);
  for (const [i,row] of rows.entries()) {
    row.rank=i && !compare(rows[i-1],row) ? rows[i-1].rank : i+1;
    row.tied=row.rank!==i+1 || Boolean(rows[i+1] && !compare(row,rows[i+1]));
  }
  return rows;
}

const pitcherKey=p=>p.sourceCharId+":"+p.fieldingHand;
const starter=players=>players.find(p=>p.fieldingPosition===0);

function history(g,id,warn,error) {
  const side=sides.find(s=>g.lineup?.[s]?.teamId===id);
  const players=g.lineup?.[side]?.players;
  if (!Array.isArray(players) || players.length!==9 || !starter(players)) {
    warn("Missing confirmed lineup for game "+g.gameNumber+". Check rotation and appearances manually.");
    return null;
  }
  const order=g.pitching?.[id];
  const appearances=new Set();
  const byId=new Map(players.map(p=>[p.playerId,p]));
  const used=new Set(), pitchers=new Map();
  const inspect=(playerId)=>{
    const p=byId.get(playerId);
    if (!p) return error("A pitcher is missing from the lineup in game "+g.gameNumber+".");
    if (p.superstar) error("A superstar pitched in game "+g.gameNumber+".");
    const key=pitcherKey(p);
    if (pitchers.has(key) && pitchers.get(key)!==playerId)
      error("Only one pitcher per character and throwing hand may pitch.");
    pitchers.set(key,playerId);
    appearances.add(p);
  };
  inspect(starter(players).playerId);
  const lines=g.result?.lines?.filter(l=>l.teamId===id) ?? [];
  for (const l of lines) if (l.pitches>0) inspect(l.id);
  if (order!==undefined && (!Array.isArray(order) || order.some(entry=>!entry?.playerId))) {
    error("Check the pitching order for game "+g.gameNumber+".");
  } else if (Array.isArray(order) && order.length) {
    if (order[0].playerId!==starter(players).playerId) error("Pitching order must start with the starting pitcher.");
    for (const entry of order) {
      inspect(entry.playerId);
      if (used.has(entry.playerId)) error("Pitcher re-entry is prohibited.");
      used.add(entry.playerId);
    }
    const {outs,tired}=order[0];
    if (!Number.isInteger(outs) || outs<0) warn("Verify starter innings or fatigue in game "+g.gameNumber+".");
    else if (outs<9 && tired===false) error("The starter must pitch three innings unless tired.");
    else if (outs<9 && tired!==true) {
      if (order.length>1) warn("Game "+g.gameNumber+" starter left after "+outs+" outs. Confirm the starter was tired before the change.");
      else warn("Verify the shortened game and starter innings in game "+g.gameNumber+".");
    }
    if (lines.some(l=>l.pitches>0 && !used.has(l.id))) error("Pitching order is missing a recorded pitcher.");
  } else {
    warn("Verify starter innings or fatigue and no re-entry for game "+g.gameNumber+".");
    if (lines.length!==9 || lines.some(l=>!Number.isInteger(l.pitches) || l.pitches<0))
      warn("Missing relief history for game "+g.gameNumber+". Check pitcher rest manually.");
  }
  return {players,appearances,starter:starter(players)};
}

const samePitcher=(a,b)=>a.playerId===b.playerId || pitcherKey(a)===pitcherKey(b);

function checkRest(current,past,error) {
  const recent=past.slice(-2);
  if (recent.some(h=>h && samePitcher(h.starter,current.starter)))
    error("Choose a starter who did not start either previous game.");
  for (const p of current.appearances) {
    if (recent.length===2 && recent.every(h=>h && [...h.appearances].some(q=>samePitcher(p,q))))
      error("A pitcher must rest after two consecutive appearances.");
    const copies=new Set([...current.players,...past.flatMap(h=>h?.players ?? [])]
      .filter(q=>q.sourceCharId===p.sourceCharId).map(q=>q.playerId));
    if (copies.size<3) continue;
    const previous=past.flatMap(h=>h ? [...h.appearances] : []).filter(q=>copies.has(q.playerId));
    const pitched=new Set([...previous,...current.appearances].filter(q=>copies.has(q.playerId)).map(q=>q.playerId));
    if (pitched.size>2 || previous.some(q=>q.playerId!==p.playerId && pitcherKey(q)===pitcherKey(p)))
      error("Only one left-handed and one right-handed copy may pitch in this series.");
  }
}

export function reviewPitching(game,teamId,prior=[]) {
  const errors=[],warnings=[];
  const error=msg=>errors.push(msg), warn=msg=>warnings.push(msg);
  const current=history(game,teamId,warn,error);
  const previous=prior.filter(g=>g.seriesId===game.seriesId && g.gameNumber<game.gameNumber && scored(g))
    .sort((a,b)=>a.gameNumber-b.gameNumber);
  if (previous.length!==game.gameNumber-1) warn("Check pitcher rest against the missing earlier games.");
  const past=previous.map(g=>history(g,teamId,warn,error));
  if (current) checkRest(current,past,error);
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)]};
}

function checkTeam(book,game,prior,side,lineup,errors,warnings) {
  const id=game[side],team=club(book,id);
  const error=message=>errors.push(team.league.abbreviation+": "+message);
  const warn=message=>warnings.push(team.league.abbreviation+": "+message);
  const players=lineup[side]?.players;
  if (lineup[side]?.teamId!==id || !Array.isArray(players) || players.length!==9 ||
      new Set(players.map(p=>p?.playerId)).size!==9 || new Set(players.map(p=>p?.fieldingPosition)).size!==9 ||
      players.some(p=>!p || !Number.isInteger(p.fieldingPosition) || p.fieldingPosition<0 || p.fieldingPosition>8 ||
        !["Left","Right"].includes(p.fieldingHand) || !["Left","Right"].includes(p.battingHand) ||
        typeof p.superstar!=="boolean" || typeof p.captain!=="boolean" ||
        !team.rows.some(r=>r.playerId===p.playerId && r.source===p.sourceCharId)))
    return error("Choose nine distinct active players with their characters, positions, hands and flags.");
  if (players.filter(p=>p.captain).length!==1 || players.some(p=>p.captain && !captainSlots.has(p.sourceCharId) ||
      p.playerId===book.bowserId && !p.captain))
    error("Choose one captain and keep the designated Bowser as captain.");
  for (const p of players) {
    const h=book.hands[p.playerId];
    if (h && (["Right","Left"][h.bat]!==p.battingHand || ["Right","Left"][h.field]!==p.fieldingHand))
      error("Check the player's saved hands.");
  }
  const past=prior.map(g=>history(g,id,warn,error));
  const wins=prior.filter(g=>won(g,id)).length;
  const losses=prior.filter(g=>won(g,g.away===id ? g.home : g.away)).length;
  if (game.playoff && Math.max(wins,losses)>game.seriesLength/2) error("This playoff series is complete.");
  const stars=players.filter(p=>p.superstar);
  const required=game.playoff ? Math.max(0,losses-wins) : losses;
  if (stars.length!==required) error("Choose exactly "+required+" superstar(s) for this game.");
  const usedStars=new Set(past.flatMap(h=>h?.players.filter(p=>p.superstar).map(p=>p.sourceCharId) ?? []));
  for (const p of stars) {
    if (usedStars.has(p.sourceCharId)) error("A superstar character cannot repeat in the series.");
    usedStars.add(p.sourceCharId);
  }
  const deadline=game.playoff ? 2 : 3;
  if (game.gameNumber===deadline && past.every(Boolean)) {
    const active=new Set([...players,...past.flatMap(h=>h.players)].map(p=>p.playerId));
    if (![...team.rows,book.reserves[id]].every(p=>active.has(p.playerId)))
      error("All ten players must appear by game "+deadline+". Rotate the reserve.");
  }
  const start=starter(players);
  if (start.superstar) error("A superstar cannot pitch.");
  const current=game.pitching?.[id] ? history({...game,lineup},id,warn,error) : null;
  checkRest(current ?? {players,starter:start,appearances:new Set([start])},past,error);
  if (!current) warn("Track relief, three starter innings or fatigue, no re-entry and superstar pitching during play.");
}

export function checkSeriesGame(book,gameId,lineup) {
  const errors=[],warnings=[];
  const game=book.games.find(g=>g.id===gameId);
  if (!game?.seriesId || !lineup) return {errors:["Choose a scheduled series game and a lineup."],warnings};
  const prior=book.games.filter(g=>g.seriesId===game.seriesId && g.gameNumber<game.gameNumber)
    .sort((a,b)=>a.gameNumber-b.gameNumber);
  if (prior.length!==game.gameNumber-1 || !prior.every(scored))
    return {errors:["Record each earlier game in this series first."],warnings};
  if (book.venues[game.away]===undefined || book.venues[game.home]===undefined)
    errors.push("Choose stadium rights for both clubs.");
  const shared=!game.playoff && game.gameNumber===3 && book.venues[game.away]?.kind!=="flex" &&
    book.venues[game.away]?.stadium===book.venues[game.home]?.stadium;
  if (shared) {
    if (lineup.stadium!=="Rio random" && !(lineup.agreed===true && stadiums.includes(lineup.stadium)))
      errors.push("Agree on a shared game-three stadium or choose Rio random.");
  } else {
    try {
      if (lineup.stadium!==stadiumFor(book,game.venueTeam,lineup.stadium)) errors.push("Use the scheduled club's stadium.");
    } catch (e) { errors.push(e.message); }
  }
  for (const side of sides) checkTeam(book,game,prior,side,lineup,errors,warnings);
  return {errors,warnings};
}
