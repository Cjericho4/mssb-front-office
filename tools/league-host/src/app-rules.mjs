// Made by scripts/sync-rules.mjs from Front Office (tools/clonemaker/app/ui). Do not edit.
// It holds the app's own functions, so that the website and the app cannot disagree.
// ../clonemaker/app/ui/league-transactions.mjs
var stadiums = ["Mario Stadium", "Bowser Castle", "Wario Palace", "Yoshi Park", "Peach Garden", "DK Jungle"];

// ../clonemaker/app/ui/rio-roster.mjs
var positions = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
var captainSlots = /* @__PURE__ */ new Set([0, 1, 4, 6, 2, 9, 5, 17, 11, 3, 10, 19]);

// ../clonemaker/app/ui/league-book.mjs
var fields = ["ab", "hits", "hr", "rbi", "walks", "outs", "strikeouts"];
var club = (book, id) => book.teams.find((t) => t.league.teamId === id);
function totals(book, teamId) {
  const rows = /* @__PURE__ */ new Map();
  for (const { result } of book.games) {
    if (!result || result.rehearsal) continue;
    for (const p of result.lines) {
      if (teamId !== void 0 && p.teamId !== teamId) continue;
      const row = rows.get(p.id) || { id: p.id, games: 0 };
      row.name = p.name;
      row.number = p.number;
      row.games++;
      for (const key of fields) row[key] = (row[key] || 0) + p[key];
      rows.set(p.id, row);
    }
  }
  return Array.from(rows.values()).sort((a, b) => b.hits - a.hits || b.rbi - a.rbi || a.name.localeCompare(b.name));
}
function standings(book) {
  const records = new Map(book.teams.map((t) => [t.league.teamId, {
    team: t.league,
    wins: 0,
    losses: 0,
    ties: 0,
    scored: 0,
    allowed: 0
  }]));
  for (const { away, home, result } of book.games) {
    if (!result || result.rehearsal) continue;
    for (const [id, a, b] of [[away, result.away, result.home], [home, result.home, result.away]]) {
      const row = records.get(id);
      row[a === b ? "ties" : a > b ? "wins" : "losses"]++;
      row.scored += a;
      row.allowed += b;
    }
  }
  return [...records.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.team.displayName.localeCompare(b.team.displayName));
}

// ../clonemaker/app/ui/season-series.mjs
var scored = (g) => g.result && !g.result.rehearsal;
var won = (g, id) => g.home === id ? g.result.home > g.result.away : g.result.away > g.result.home;
function seriesStandings(book) {
  const games = book.games.filter((g) => g.seriesId && !g.playoff && scored(g));
  const rows = standings({ ...book, games });
  const id = (r) => r.team.teamId;
  for (const row of rows) {
    row.differential = games.reduce((sum, g) => {
      const diff = Math.max(-10, Math.min(10, g.result.home - g.result.away));
      return sum + (g.home === id(row) ? diff : g.away === id(row) ? -diff : 0);
    }, 0);
    const group = rows.filter((r) => r.wins === row.wins);
    const opponents = group.filter((r) => r !== row).map(id);
    const mutual = games.filter((g) => g.home === id(row) ? opponents.includes(g.away) : g.away === id(row) && opponents.includes(g.home));
    const complete = opponents.every((other) => mutual.filter((g) => g.away === other || g.home === other).length === 3);
    row.headToHead = opponents.length && complete ? mutual.filter((g) => won(g, id(row))).length : null;
  }
  for (const row of rows) if (rows.some((r) => r.wins === row.wins && r.headToHead === null)) row.headToHead = null;
  const compare = (a, b) => b.wins - a.wins || b.headToHead - a.headToHead || b.differential - a.differential;
  rows.sort(compare);
  for (const [i, row] of rows.entries()) {
    row.rank = i && !compare(rows[i - 1], row) ? rows[i - 1].rank : i + 1;
    row.tied = row.rank !== i + 1 || Boolean(rows[i + 1] && !compare(row, rows[i + 1]));
  }
  return rows;
}

// ../clonemaker/app/ui/rio-versions.mjs
var rioVersions = Object.freeze({
  "2.3.2": { fastResetStars: true, quickMatch: true },
  "2.3.1": { fastResetStars: false, quickMatch: false },
  "2.3.0": { fastResetStars: false, quickMatch: false }
});

// ../clonemaker/app/ui/stock-hud.mjs
var stockHands = Object.freeze(["Right", "Left"]);
var stockCharacters = Object.freeze([
  "Mario",
  "Luigi",
  "DK",
  "Diddy",
  "Peach",
  "Daisy",
  "Yoshi",
  "Baby Mario",
  "Baby Luigi",
  "Bowser",
  "Wario",
  "Waluigi",
  "Koopa(G)",
  "Toad(R)",
  "Boo",
  "Toadette",
  "Shy Guy(R)",
  "Birdo",
  "Monty",
  "Bowser Jr",
  "Paratroopa(R)",
  "Pianta(B)",
  "Pianta(R)",
  "Pianta(Y)",
  "Noki(B)",
  "Noki(R)",
  "Noki(G)",
  "Bro(H)",
  "Toadsworth",
  "Toad(B)",
  "Toad(Y)",
  "Toad(G)",
  "Toad(P)",
  "Magikoopa(B)",
  "Magikoopa(R)",
  "Magikoopa(G)",
  "Magikoopa(Y)",
  "King Boo",
  "Petey",
  "Dixie",
  "Goomba",
  "Paragoomba",
  "Koopa(R)",
  "Paratroopa(G)",
  "Shy Guy(B)",
  "Shy Guy(Y)",
  "Shy Guy(G)",
  "Shy Guy(Bk)",
  "Dry Bones(Gy)",
  "Dry Bones(G)",
  "Dry Bones(R)",
  "Dry Bones(B)",
  "Bro(F)",
  "Bro(B)"
]);
var stockStadiums = Object.freeze([
  "Mario Stadium",
  "Bowser Castle",
  "Wario Palace",
  "Yoshi Park",
  "Peach Garden",
  "DK Jungle"
]);
var newGameMethods = Object.freeze(["menu", "rosters"]);

// ../clonemaker/app/ui/sha256.mjs
var K = Uint32Array.from("428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2".split(" "), (x) => parseInt(x, 16));

// ../clonemaker/app/ui/season-credit.mjs
var labels = ["Away", "Home"];
var counts = ["Balls", "Strikes", "Outs", "Star Chance", "Chemistry Links on Base", ...labels.flatMap((s) => [s + " Hits", s + " Stars"])];
var lines = labels.map((s) => s + " Inning Scores");

// ../clonemaker/app/ui/stock-results.mjs
var stockLogos = Object.freeze([
  "Mario Sunshines",
  "Mario All Stars",
  "Mario Fireballs",
  "Mario Heroes",
  "Luigi Mansioneers",
  "Luigi Leapers",
  "Luigi Vacuums",
  "Luigi Gentlemen",
  "Peach Monarchs",
  "Peach Princesses",
  "Peach Dynasties",
  "Peach Roses",
  "Daisy Queen Bees",
  "Daisy Petals",
  "Daisy Cupids",
  "Daisy Lillies",
  "Yoshi Islanders",
  "Yoshi Flutters",
  "Yoshi Speed Stars",
  "Yoshi Eggs",
  "Birdo Bows",
  "Birdo Fans",
  "Birdo Models",
  "Birdo Beauties",
  "Wario Greats",
  "Wario Beasts",
  "Wario Steakheads",
  "Wario Garlics",
  "Waluigi Flankers",
  "Waluigi Mashers",
  "Waluigi Smart Alecks",
  "Waluigi Mystiques",
  "DK Kongs",
  "DK Animals",
  "DK Wild Ones",
  "DK Explorers",
  "Diddy Tails",
  "Diddy Red Caps",
  "Diddy Ninjas",
  "Diddy Survivors",
  "Bowser Monsters",
  "Bowser Black Stars",
  "Bowser Blue Shells",
  "Bowser Flames",
  "Jr Pixies",
  "Jr Rookies",
  "Jr Bombers",
  "Jr Fangs"
]);

// ../clonemaker/app/ui/season-art.mjs
var MiB = 1024 * 1024;
var crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = i >>> 1 ^ (i & 1 ? 3988292384 : 0);
  return i;
});

// ../clonemaker/app/ui/season-rio.mjs
function rioRoster(book, teamId, { logo, uniforms = {} } = {}) {
  const team = club(book, teamId);
  if (!team) throw Error("Choose a club.");
  const person = (r) => {
    if (r.source == null) return {};
    const hands = book.hands[r.playerId] ?? { bat: 0, field: 0 };
    const [home, away] = uniforms[r.playerId] ?? [];
    return {
      CharID: r.source,
      "Batting Hand": hands.bat,
      "Fielding Hand": hands.field,
      "Player ID": r.playerId,
      "Player Name": r.label || stockCharacters[r.source],
      ...r.number ? { "Jersey Number": r.number } : {},
      ...home ? { "Home Uniform": home } : {},
      ...away ? { "Away Uniform": away } : {}
    };
  };
  const reserve = book.reserves?.[teamId];
  return {
    "Roster Format": 1,
    ID: teamId.replaceAll("-", "").toLowerCase(),
    Name: team.league.displayName,
    ...logo === void 0 ? {} : { Logo: logo },
    // Rio refuses a tenth entry in Players and keeps a list that it does not know.
    ...reserve?.source != null ? { Bench: [person(reserve)] } : {},
    Players: team.rows.map((r) => ({
      ...person(r),
      "Fielding Position": r.pos,
      Superstar: Number(Boolean(r.star)),
      Captain: Number(Boolean(r.captain))
    }))
  };
}
export {
  captainSlots,
  stockCharacters as characters,
  positions,
  rioRoster,
  seriesStandings,
  stadiums,
  standings,
  totals
};
