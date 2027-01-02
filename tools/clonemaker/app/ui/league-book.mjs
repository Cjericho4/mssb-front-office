import {roster, validateReserve, validateTransactions, validateMoves, venueChange, agreement, exchange} from "./league-transactions.mjs";
export {stadiums, stadiumFor} from "./league-transactions.mjs";
import {checkFileVersion, leagueFormat, newId, uuid, validateLeague, validateUniforms} from "./league.mjs";
import {captainSlots} from "./rio-roster.mjs";

export const bookFormat = "mssb-league-season-v2";
export const backupNote = "This backup uses season format 2. Each computer needs a Front Office version that reads format 2.";
const digest = /^[a-f0-9]{64}$/;
const count = x => Number.isSafeInteger(x) && x >= 0 && x <= 65535;
const text = s => typeof s === "string" && s.trim() && s.length <= 64 && !/\p{Cc}/u.test(s);
const fields = ["ab", "hits", "hr", "rbi", "walks", "outs", "strikeouts"];
function check(ok, message) {
  if (!ok) throw Error(message);
}

export const club = (book, id) => book.teams.find(t => t.league.teamId === id);
function settings(allStar=false) {
  return {allStar,locked:false,trades:[],proposals:[],tradesClosed:false,reserves:{},venues:{},hands:{}};
}

export function createSeason(name,{allStar}={}) {
  return validateBook({format:bookFormat, id:newId(), name:name.trim(), teams:[], games:[], ...settings(allStar)});
}

function validateResult(r, game) {
  for (const flag of [r.rehearsal,r.stock,r.nativeDraft])
    check(flag === undefined || typeof flag === "boolean", "Check game flags.");
  check(!(r.stock && r.nativeDraft), "Choose one result format.");
  // Older results do not say how the players were matched.
  check([undefined,"playerId","battingOrder"].includes(r.matchedBy) && [undefined,true].includes(r.orderConfirmed),
    "Check how this result was matched to the players.");
  check(typeof r.gameId === "string" && /^[0-9a-f]{1,13}$/.test(r.gameId) && ((r.nativeDraft === true || r.stock === true)
    ? r.hudSha256 === undefined && r.isoSha256 === undefined
    : digest.test(r.hudSha256) && digest.test(r.isoSha256)) && count(r.away) && count(r.home), "Invalid game result.");
  check(Array.isArray(r.lines) && r.lines.length === 18 &&
    new Set(r.lines.map(p => p.id)).size === 18 &&
    r.lines.every((p,i) => p.teamId === (i < 9 ? game.away : game.home) &&
      typeof p.id === "string" && uuid.test(p.id) && text(p.name) && typeof p.number === "string" && /^\d{0,3}$/.test(p.number) &&
      (p.pitches === undefined || count(p.pitches)) && fields.every(key => count(p[key])) && p.hr <= p.hits && p.hits <= p.ab),
    "Check the 18 individual player lines.");
}

function migrate(book) {
  // v1 wrote nine scheduled Away lines first, even for reversed native games.
  const games = book.games.map(g => g.result === undefined ? g : {...g, result:{...g.result,
    lines:g.result.lines.map((p,i) => ({...p,teamId:i < 9 ? g.away : g.home}))}});
  return {...book,format:bookFormat,...settings(),games};
}

function draftPlayers(book) {
  return book.teams.flatMap(t => roster(book,t).filter(r => r.source !== null).map(r => ({
    playerId:r.playerId, teamId:t.league.teamId, source:r.source,
    stats:Object.fromEntries(Object.entries(r.stats ?? {}).sort(([a],[b]) => a.localeCompare(b)))
  })));
}

export function lockSeason(book,{bowserId}={}) {
  check(!book.locked && book.teams.length >= 2, "Register at least two clubs before locking the draft.");
  return validateBook({...book,locked:true,...(bowserId ? {bowserId} : {}),draft:draftPlayers(book),firstLockedTrade:book.trades.length});
}

function replayDraft(book,tradeCount) {
  const {draft,firstLockedTrade,trades} = book;
  check(Array.isArray(draft) && Number.isInteger(firstLockedTrade) &&
    firstLockedTrade >= 0 && firstLockedTrade <= trades.length, "Check the locked draft.");
  check(!book.allStar || firstLockedTrade === 0, "Check the first trade of the locked draft.");
  check(Number.isInteger(tradeCount) && tradeCount>=firstLockedTrade && tradeCount<=trades.length,
    "Check the number of trades at the time of the lineup.");
  const owners = new Map(draft.map(p => [p.playerId,p]));
  check(owners.size===draft.length, "Check duplicate players in the locked draft.");
  for (const transaction of trades.slice(firstLockedTrade,tradeCount)) {
    const move = (id,a,b) => {
      const player = owners.get(id);
      check(player?.teamId === a, "Trade history conflicts with the locked draft.");
      owners.set(id,{...player,teamId:b});
    };
    if (transaction.moves) {
      for (const m of transaction.moves) if (!m.stadium) move(m.playerId,m.from,m.to);
    } else {
      const {from,to,playerId,returnId} = transaction;
      move(playerId,from,to);
      if (returnId !== null) move(returnId,to,from);
    }
  }
  return owners;
}

export function ownersAt(book,tradeCount) {
  check(book.allStar && book.locked, "Use a locked All-Star draft.");
  const owners=replayDraft(book,tradeCount);
  return new Map(Array.from(owners,([id,p])=>[id,p.teamId]));
}

function validateDraft(book) {
  const owners=replayDraft(book,book.trades.length);
  const current = draftPlayers(book);
  check(current.length === owners.size && current.every(p => {
    const saved = owners.get(p.playerId);
    return saved?.teamId === p.teamId && saved.source === p.source &&
      JSON.stringify(saved.stats) === JSON.stringify(p.stats);
  }), "Draft locked. Keep the drafted players, characters and stat overrides. Use Trade to change clubs.");
}

export function regularRotation(p1,p2) {
  return [
    {away:p2,home:p1,host:p1,venueTeam:p1},
    {away:p1,home:p2,host:p2,venueTeam:p2},
    {away:p1,home:p2,host:p1,venueTeam:p1}
  ];
}

export function validateBook(book) {
  checkFileVersion(book,"Restore backup");
  check(typeof book?.format === "string" && book.format.startsWith("mssb-league-season-v"), "Choose a valid season with a name.");
  if (book?.format === "mssb-league-season-v1" && Array.isArray(book.games)) book = migrate(book);
  check(typeof book?.locked === "boolean" && Array.isArray(book.trades), "Check the draft and trades.");
  check(book?.format === bookFormat && uuid.test(book.id) && text(book.name) &&
    Array.isArray(book.teams) && Array.isArray(book.games), "Choose a valid season with a name.");
  const players = new Set(), teams = new Set(), codes = new Set();
  for (const t of book.teams) {
    check(t.format === leagueFormat && t.rows?.length === 9, "Use League setup on this team first.");
    validateLeague(t);
    validateUniforms(t);
    const {teamId, abbreviation} = t.league;
    check(!teams.has(teamId) && !codes.has(abbreviation), "Give each club a different ID and abbreviation.");
    teams.add(teamId);
    codes.add(abbreviation);
    validateReserve(book,t);
    for (const row of roster(book,t)) {
      if (row.source === null) continue;
      check(!players.has(row.playerId), "This player already belongs to another club. Use Trade instead.");
      players.add(row.playerId);
      check(!row.captain || captainSlots.has(row.source), "Choose an eligible captain before this trade.");
    }
  }
  check(book.hands && typeof book.hands === "object" && !Array.isArray(book.hands) &&
    Object.entries(book.hands).every(([id,h]) => players.has(id) && h &&
      [0,1].includes(h.bat) && [0,1].includes(h.field)), "Check the batting and fielding hands.");
  validateTransactions(book,teams,players);
  for (const transaction of book.trades) {
    if (book.allStar) {
      check(book.locked && book.proposals.some(p=>p.id===transaction.id && p.status==="executed" &&
        JSON.stringify(p.moves)===JSON.stringify(transaction.moves)), "Check the executed trade.");
      validateMoves(transaction.moves,teams);
      continue;
    }
    const {from,to,playerId,returnId} = transaction;
    check(from !== to && teams.has(from) && teams.has(to) && typeof playerId === "string" && uuid.test(playerId) &&
      (returnId === null || (typeof returnId === "string" && uuid.test(returnId) && returnId !== playerId)),
      "Check the trade history.");
  }
  if (book.locked) validateDraft(book);
  else check(book.draft === undefined && book.firstLockedTrade === undefined, "Check the draft lock.");
  const ids = new Set(), results = new Set(), series = new Map(), starts = new Set();
  const excluded=book.discardedGameIds===undefined ? [] : book.discardedGameIds;
  check(Array.isArray(excluded) && excluded.every(id=>typeof id==="string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(id)),
    "Check discarded Rio game IDs.");
  const discarded=new Set(excluded);
  check(discarded.size===excluded.length,"Check repeated discarded Rio game IDs.");
  for (const g of book.games) {
    check(!discarded.has(g.liveId) && !discarded.has(g.result?.gameId),
      "This Rio game was aborted or cleared. Start a new game.");
    check(uuid.test(g.id) && !ids.has(g.id) && text(g.round) && g.away !== g.home &&
      teams.has(g.away) && teams.has(g.home), "Choose two different clubs and enter a round.");
    ids.add(g.id);
    if (book.allStar) check(book.venues[g.away] && book.venues[g.home], "Set both stadiums before scheduling.");
    if (g.lineup?.startGameId !== undefined) {
      const key=g.lineup.startGameId;
      check(typeof key==="string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(key) && !starts.has(key),
        "Use a different starting game ID for each matchup.");
      starts.add(key);
    }
    if (book.allStar || g.seriesId !== undefined) {
      check(book.allStar && book.locked && typeof g.seriesId === "string" && uuid.test(g.seriesId) &&
        typeof g.playoff === "boolean" && (g.playoff ? [3,5,7].includes(g.seriesLength) : g.seriesLength===3) &&
        Number.isInteger(g.gameNumber) && g.gameNumber>=1 && g.gameNumber<=g.seriesLength &&
        [g.home,g.away].includes(g.host) && [g.home,g.away].includes(g.venueTeam) &&
        (g.week==="Floating" || Number.isInteger(g.week) && g.week>0 && (g.playoff || g.week<=6)), "Check the series schedule.");
      const group=series.get(g.seriesId) ?? [];
      group.push(g);
      series.set(g.seriesId,group);
    }
    if (g.result !== undefined) {
      if (g.seriesId) check(g.lineup && g.result?.stock===true,"A series result needs its original stock lineup.");
      validateResult(g.result,g);
      check(!results.has(g.result.gameId), "This Rio game is already in the season.");
      results.add(g.result.gameId);
    }
  }
  for (const group of series.values()) {
    const first=group.find(g=>g.gameNumber===1) ?? group[0], pair=[first.home,first.away];
    check(group.length===first.seriesLength && new Set(group.map(g=>g.gameNumber)).size===group.length &&
      group.every(g=>g.seriesLength===group.length && g.playoff===first.playoff && g.week===first.week &&
        pair.includes(g.home) && pair.includes(g.away)), "Keep all games in a series together.");
    const scored=group.filter(g=>g.result && !g.result.rehearsal);
    check(scored.every(g=>g.gameNumber<=scored.length),"Record each earlier game in this series first.");
    if (!first.playoff) {
      const rotation=regularRotation(first.home,first.away);
      check(group.every(g=>Object.entries(rotation[g.gameNumber-1]).every(([key,id])=>g[key]===id)),
        "Check home, away, host and stadium owner in the regular series.");
    }
  }
  return book;
}

export function saveClub(book, team) {
  const old = club(book, team.league?.teamId);
  check(old || !book.locked, "Draft locked. Start a new season to register another club.");
  const teams = old ? book.teams.map(t => t === old ? team : t) : [...book.teams, team];
  const hands={...book.hands};
  if (old && !book.locked) for (const r of old.rows)
    if (!team.rows.some(p=>p.playerId===r.playerId)) delete hands[r.playerId];
  return validateBook({...book, teams,hands});
}

export function trade(book, from, index, to, target) {
  check(!book.allStar && !book.tradesClosed, "Use a trade agreement during the trade window.");
  const a = club(book, from), b = club(book, to);
  const left = a?.rows[index], right = b?.rows[target];
  check(Number.isInteger(index) && Number.isInteger(target) && a !== b && left && right && left.source !== null, "Select a player and another club.");
  function replace(team, before, after) {
    const row = {...after, pos:before.pos};
    return {...team, rows:team.rows.map(r => r === before ? row : r)};
  }
  const teams = book.teams.map(t => t === a ? replace(a,left,right) : t === b ? replace(b,right,left) : t);
  for (const t of teams) check(t.rows.filter(r=>r.captain).length <= 1,
    "This would give a team two captains. Change the captain in the editor first.");
  const transaction = {from,to,playerId:left.playerId,returnId:right.playerId ?? null};
  return validateBook({...book, teams, trades:[...book.trades,transaction]});
}

export function setHands(book,playerId,bat,field) {
  return validateBook({...book,hands:{...book.hands,[playerId]:{bat,field}}});
}

export function setReserve(book,teamId,row) {
  check(!book.locked && book.allStar && row, "Choose a reserve before locking the All-Star draft.");
  const hands={...book.hands}, previous=book.reserves[teamId];
  if (previous && previous.playerId!==row.playerId) delete hands[previous.playerId];
  return validateBook({...book,hands,reserves:{...book.reserves,[teamId]:{...row,captain:false}}});
}

export function rotateReserve(book,teamId,index) {
  const team = club(book,teamId), reserve = book.reserves[teamId], active = team?.rows[index];
  check(reserve && Number.isInteger(index) && active && active.source !== null, "Select an active player and a reserve.");
  const rows = team.rows.map(r => r === active ? {...reserve,pos:r.pos,captain:false,star:false} : r);
  const teams = book.teams.map(t => t === team ? {...team,rows} : t);
  return validateBook({...book,teams,reserves:{...book.reserves,[teamId]:{...active,captain:false,star:false}}});
}

export function setVenue(book,teamId,kind,stadium) {
  return validateBook(venueChange(book,teamId,kind,stadium));
}

export function proposeTrade(book,moves) {
  const proposal = agreement(book,moves);
  const next = {...book,proposals:[...book.proposals,proposal]};
  executeTrade(next,proposal.id);
  return validateBook(next);
}

function resolveTrade(book,id,status) {
  const proposal = book.proposals.find(p => p.id === id);
  check(proposal?.status === "pending", "Choose a pending agreement.");
  return {...book,proposals:book.proposals.map(p => p === proposal ? {...p,status} : p)};
}

export function executeTrade(book,id) {
  check(!book.tradesClosed, "The trade deadline has passed.");
  const next = resolveTrade(book,id,"executed");
  const {moves} = next.proposals.find(p => p.id === id);
  return validateBook({...exchange(next,moves),trades:[...book.trades,{id,moves}]});
}

export function vetoTrade(book,id) {
  return validateBook(resolveTrade(book,id,"vetoed"));
}

export function closeTrades(book) {
  return validateBook({...book,tradesClosed:true});
}

export function schedule(book, away, home, round) {
  return validateBook({...book, games:[...book.games, {id:newId(),away,home,round:round.trim()}]});
}

// Rio 2.2.0 MSB_StatTracker.h, cCharIdToCharName. These are assigned slots.
const slotNames = ["Mario","Luigi","DK","Diddy","Peach","Daisy","Yoshi","Baby Mario","Baby Luigi",
  "Bowser","Wario","Waluigi","Koopa(G)","Toad(R)","Boo","Toadette","Shy Guy(R)","Birdo","Monty",
  "Bowser Jr","Paratroopa(R)","Pianta(B)","Pianta(R)","Pianta(Y)","Noki(B)","Noki(R)","Noki(G)",
  "Bro(H)","Toadsworth","Toad(B)","Toad(Y)","Toad(G)","Toad(P)","Magikoopa(B)","Magikoopa(R)",
  "Magikoopa(G)","Magikoopa(Y)","King Boo","Petey","Dixie","Goomba","Paragoomba","Koopa(R)",
  "Paratroopa(G)","Shy Guy(B)","Shy Guy(Y)","Shy Guy(G)","Shy Guy(Bk)","Dry Bones(Gy)",
  "Dry Bones(G)","Dry Bones(R)","Dry Bones(B)","Bro(F)","Bro(B)"];

function nativeLineup(team, roster, label, hud, report) {
  const available = new Map(roster.players.map(p => [p.playerId, p]));
  return Array.from({length:9}, (_,i) => {
    const key = label+" Roster "+i;
    const player = available.get(hud[key]?.LeaguePlayerID);
    check(player && available.delete(player.playerId) && slotNames[player.sourceCharId] &&
      [hud[key], report["Character Game Stats"][key]].every(row =>
        row?.RosterID === i && row.LeagueTeamID === team.league.teamId &&
        row.LeagueClub === team.league.abbreviation && row.LeaguePlayerID === player.playerId &&
        row.LeaguePlayerName === player.displayName && row.JerseyNumber === player.number &&
        row.LeagueCharID === player.sourceCharId && row.CharID === slotNames[player.sourceCharId]),
      "Check the native draft identity on "+key+".");
    return player;
  });
}

export function recordGame(book, id, files) {
  const game = book.games.find(g => g.id === id);
  check(game && !game.result, "Select an unplayed game.");
  const manifest = files.find(f => ["mssb-matchup-v1","mssb-native-league-v1"].includes(f?.format));
  const final = files.find(f => f?.format === "rio-broadcast-v1");
  const report = files.find(f => f?.["Character Game Stats"]);
  check(files.length === 3 && manifest && final && report,
    "Select the matchup manifest, final Rio snapshot and decoded stat report together.");
  const hud = final.hud;
  const gameId = String(report.GameID).replaceAll(",","");
  const native = manifest.format === "mssb-native-league-v1";
  const sourceMatches = native
    ? report["Loaded from HUD"] === 0 && final.hudSha256 === "" && manifest.teams?.length === 2
    : report["Loaded from HUD"] === 1 && manifest.hudSha256 === final.hudSha256;
  check(final.phase === "frame" && final.gameOver === true && hud &&
    sourceMatches && String(hud.GameID).replaceAll(",","") === gameId &&
    report["Quitter Team"] === "None" &&
    Array.isArray(report.Events) && report.Events.length && hud["Event Num"] === (report.Events.length-1)+"b",
    "The final snapshot, starting HUD or completed game does not match.");
  const lines = [], slots = new Set();
  const reversed = native && hud["Away Roster 0"]?.LeagueTeamID === game.home;
  const away = reversed ? "Home" : "Away", home = reversed ? "Away" : "Home";
  for (const [side, label] of [["away",away],["home",home]]) {
    const team = club(book, game[side]);
    const roster = native ? manifest.teams[side === "home" ? 0 : 1] : manifest[side];
    check(roster.teamId === game[side] && roster.players.length === 9 &&
      hud[label+" Score"] === report[label+" Score"], "Check the clubs, sides and final score.");
    const lineup = native ? nativeLineup(team,roster,label,hud,report) : roster.players;
    for (const [i,p] of lineup.entries()) {
      const key = label+" Roster "+i;
      const stats = report["Character Game Stats"][key];
      check(team.rows.some(r=>r.playerId === p.playerId && r.source === p.sourceCharId &&
        (r.number ?? "") === (p.number ?? "")), "This game needs the original rosters. Check player IDs, characters and numbers.");
      if (!native) {
        check(Number.isInteger(p.charId) && slotNames[p.charId] && !slots.has(p.charId) &&
          [hud[key],stats].every(s => s?.RosterID === i && s.CharID === slotNames[p.charId]),
          "Rio and Clone Maker disagree on " + key + ".");
        slots.add(p.charId);
      }
      const bat = stats["Offensive Stats"], arm = stats["Defensive Stats"];
      lines.push({teamId:game[side], id:p.playerId, name:p.displayName, number:p.number ?? "",
        ab:bat["At Bats"], hits:bat.Hits, hr:bat.Homeruns, rbi:bat.RBI,
        walks:bat["Walks (4 Balls)"], outs:arm["Outs Pitched"], strikeouts:arm.Strikeouts});
    }
  }
  const source = native ? {nativeDraft:true} : {hudSha256:manifest.hudSha256, isoSha256:manifest.isoSha256};
  const result = {gameId, ...source, away:report[away+" Score"], home:report[home+" Score"], lines};
  return validateBook({...book, games:book.games.map(g => g === game ? {...g,result} : g)});
}

export function totals(book, teamId) {
  const rows = new Map();
  for (const {result} of book.games) {
    if (!result || result.rehearsal) continue;
    for (const p of result.lines) {
      if (teamId !== undefined && p.teamId !== teamId) continue;
      const row = rows.get(p.id) || {id:p.id, games:0};
      row.name = p.name;
      row.number = p.number;
      row.games++;
      for (const key of fields) row[key] = (row[key] || 0) + p[key];
      rows.set(p.id,row);
    }
  }
  return Array.from(rows.values()).sort((a,b)=> b.hits-a.hits || b.rbi-a.rbi || a.name.localeCompare(b.name));
}

export function standings(book) {
  const records = new Map(book.teams.map(t => [t.league.teamId, {
    team:t.league, wins:0, losses:0, ties:0, scored:0, allowed:0,
  }]));
  for (const {away,home,result} of book.games) {
    if (!result || result.rehearsal) continue;
    for (const [id,a,b] of [[away,result.away,result.home],[home,result.home,result.away]]) {
      const row = records.get(id);
      row[a===b ? "ties" : a>b ? "wins" : "losses"]++;
      row.scored += a;
      row.allowed += b;
    }
  }
  return [...records.values()].sort((a,b)=>b.wins-a.wins || a.losses-b.losses ||
    a.team.displayName.localeCompare(b.team.displayName));
}
