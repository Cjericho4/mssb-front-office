import {validateLeague, validateUniforms, newId, uuid} from "./league.mjs";

function check(ok,message) {
  if (!ok) throw Error(message);
}

export function roster(book,team) {
  const reserve = book.reserves[team.league.teamId];
  return reserve ? [...team.rows,reserve] : team.rows;
}

export function validateReserve(book,team) {
  const reserve = book.reserves[team.league.teamId];
  if (book.allStar && book.locked)
    check(reserve && team.rows.every(r => r.source !== null), "Complete all ten roster spots before locking.");
  if (!reserve) return;
  check(book.allStar && Number.isInteger(reserve.source) && reserve.source >= 0 && reserve.source < 54 &&
    reserve.captain === false && typeof reserve.star === "boolean", "Check the reserve player.");
  const full = {...team,rows:roster(book,team)};
  validateLeague(full);
  validateUniforms(full);
}

export function validateMoves(moves,teams) {
  check(Array.isArray(moves) && moves.length >= 2, "Choose both sides of a trade.");
  const seen = new Set();
  const balance = new Map();
  for (const {from,to,playerId,stadium} of moves) {
    const venue = stadium === true;
    check(teams.has(from) && teams.has(to) && from !== to &&
      (venue ? playerId === undefined : stadium === undefined && typeof playerId === "string" && uuid.test(playerId)),
      "Choose a player or a stadium and a different destination club.");
    const key = venue ? from : playerId;
    check(!seen.has(key), "Trade each asset only once.");
    seen.add(key);
    for (const [id,count] of [[from,-1],[to,1]]) {
      const bucket = (venue ? "venue" : "players") + id;
      balance.set(bucket,(balance.get(bucket) ?? 0) + count);
    }
  }
  check([...balance.values()].every(n => n === 0), "Exchange equal numbers of players and stadiums per club.");
}

export function validateTransactions(book,teams,players) {
  check(typeof book.allStar === "boolean" && typeof book.tradesClosed === "boolean" &&
    Array.isArray(book.proposals), "Check season settings.");
  for (const map of [book.reserves,book.venues])
    check(map && typeof map === "object" && !Array.isArray(map) && Object.keys(map).every(id=>teams.has(id) && map[id]),
      "Check reserve and stadium owners.");
  const ids = new Set();
  for (const {id,moves,status} of book.proposals) {
    check(book.locked && book.allStar && uuid.test(id) && !ids.has(id) &&
      ["pending","vetoed","executed"].includes(status), "Check the trade agreements.");
    ids.add(id);
    validateMoves(moves,teams);
    check(moves.every(m=>m.stadium || players.has(m.playerId)), "Unknown player in a trade agreement.");
  }
  if (book.allStar) {
    const executed=book.proposals.filter(p=>p.status==="executed");
    check(executed.length===book.trades.length && new Set(book.trades.map(t=>t.id)).size===book.trades.length,
      "Check the executed trade history.");
  }
  for (const venue of Object.values(book.venues)) {
    check(["fixed","wild","flex"].includes(venue.kind) &&
      (venue.kind === "flex" ? venue.stadium === undefined : validStadium(venue.stadium)) &&
      typeof venue.changed === "boolean" && typeof venue.eligible === "boolean", "Check stadium settings.");
  }
  if (book.bowserId !== undefined) {
    check(book.locked && book.allStar && book.teams.some(t => t.rows.some(r =>
      r.playerId === book.bowserId && r.source === 9 && r.captain)),
      "Keep the locked Bowser active as captain. Rotate the receiving reserve into the lineup before trading.");
  }
}

export const stadiums = ["Mario Stadium","Bowser Castle","Wario Palace","Yoshi Park","Peach Garden","DK Jungle"];

function validStadium(name) {
  return stadiums.includes(name);
}

export function stadiumFor(book,teamId,choice) {
  const venue = book.venues[teamId];
  check(venue, "Choose a stadium for the club.");
  if (venue.kind !== "flex") return venue.stadium;
  check(validStadium(choice), "Choose a Flex stadium for this game.");
  return choice;
}

export function venueChange(book,id,kind,stadium) {
  const old = book.venues[id];
  if (book.locked && old) {
    check(old.kind === "wild" && kind === "wild" && old.eligible && !old.changed && old.stadium !== stadium,
      "Only a Wild Card owner may change stadium once after a trade.");
  }
  const next = {kind,stadium,eligible:false,changed:Boolean(book.locked && old)};
  if (kind === "flex") delete next.stadium;
  return {...book,venues:{...book.venues,[id]:next}};
}

export function agreement(book,moves) {
  check(book.allStar && book.locked && !book.tradesClosed, "Trades need a locked draft and an open trade window.");
  validateMoves(moves,new Set(book.teams.map(t=>t.league.teamId)));
  const terms=moves.map(m=>m.stadium
    ? {...m,kind:book.venues[m.from]?.kind,choice:book.venues[m.from]?.stadium}
    : {...m});
  return {id:newId(),status:"pending",moves:terms};
}

export function exchange(book,moves) {
  const reserves = {...book.reserves}, venues = {...book.venues};
  const players = new Map();
  for (const team of book.teams)
    for (const row of roster(book,team)) players.set(row.playerId,{row,id:team.league.teamId});
  for (const m of moves) {
    if (m.stadium) {
      check(book.venues[m.from], "Assign both stadiums before trading.");
      check(book.venues[m.from].kind===m.kind && book.venues[m.from].stadium===m.choice,
        "A stadium has changed. Make a new agreement.");
      venues[m.to] = {...book.venues[m.from],eligible:m.kind==="wild",changed:false};
    } else check(players.get(m.playerId)?.id === m.from, "A player has changed clubs. Make a new agreement.");
  }
  const teams = book.teams.map(team => {
    const id = team.league.teamId;
    const outgoing = moves.filter(m => m.from === id);
    if (!outgoing.length) return team;
    const incoming = moves.filter(m => m.to === id && !m.stadium);
    const replacements = new Map(outgoing.filter(m=>!m.stadium).map((m,i) =>
      [m.playerId,players.get(incoming[i].playerId).row]));
    const replace = row => {
      const next = replacements.get(row.playerId);
      return next ? {...next,pos:row.pos,captain:false,star:false} : row;
    };
    if (reserves[id]) reserves[id] = replace(reserves[id]);
    let rows = team.rows.map(replace);
    if (book.bowserId && rows.some(r=>r.playerId === book.bowserId))
      rows = rows.map(r => ({...r,captain:r.playerId === book.bowserId}));
    return {...team,rows};
  });
  return {...book,teams,reserves,venues};
}
