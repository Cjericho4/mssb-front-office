import {writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
import {
  club, createSeason, executeTrade, lockSeason, proposeTrade, rotateReserve, stadiums,
  totals, validateBook
} from "../ui/league-book.mjs";
import {registerClub, makeLineup, saveSnapshot, validateSnapshots} from "../ui/season-match.mjs";
import {scheduleSeason, seriesStandings, reviewPitching} from "../ui/season-series.mjs";
import {ensureBootSupported} from "../ui/stock-hud.mjs";
import {recordEvidence, stockLogos} from "../ui/stock-results.mjs";
import {linkGame} from "../ui/season-live.mjs";
import {positions} from "../ui/rio-roster.mjs";

const sides = ["away","home"];
const validate = book => validateSnapshots(validateBook(book));

function season() {
  let book = createSeason("Hypothetical regular season",{allStar:true});
  for (let n=0; n<14; n++) {
    const code = "T"+(n+1);
    const players = [2,2,2,1,3,4,5,6,7,8].map((source,i)=>({
      label:code+"P"+i, number:String(i+1), source, field:i===1 ? 1 : 0
    }));
    book = registerClub(book,{
      name:"Team "+(n+1), code, rio:"Test"+n, primary:"#225555", secondary:"#eeeeee",
      kind:"fixed", stadium:stadiums[n%6], players
    });
  }
  return scheduleSeason(lockSeason(book));
}

function exchangeDuplicates(book,a,b) {
  const moves = [[a,b],[b,a]].map(([from,to])=>({
    from,to,playerId:club(book,from).rows[2].playerId
  }));
  const next = proposeTrade(book,moves);
  return executeTrade(next,next.proposals.at(-1).id);
}

function prepareTeam(book,game,id,prior) {
  const n = game.gameNumber;
  if (n===3) book = rotateReserve(book,id,8);
  const team = club(book,id);
  const losses = prior.filter(g=>g.away===id ? g.result.home>g.result.away : g.result.away>g.result.home).length;
  // Slots 3, 4 and 5 start in turn. Slots 6 and 7 supply different Star characters.
  const rows = team.rows.map((r,i)=>({
    ...r, captain:i===2, pos:(i+9-(n+2))%9,
    star:(losses>0 && i===n+4) || (losses===2 && i===0)
  }));
  return validateBook({...book,teams:book.teams.map(t=>t===team ? {...t,rows} : t)});
}

function prepareGame(book,index,prior) {
  const game = book.games[index];
  const settings = {
    stadium:book.venues[game.venueTeam].stadium, agreed:true, tagSetId:123,
    rehearsal:false, starSkills:true, mercy:false
  };
  for (const [i,side] of sides.entries()) {
    book = prepareTeam(book,game,game[side],prior);
    settings[side] = {
      port:Number(game.host!==game[side]), logo:32+i, player:club(book,game[side]).player
    };
  }
  const {lineup} = makeLineup(book,game,settings);
  for (const side of sides) {
    const players = lineup[side].players;
    assert.equal(players.filter(p=>p.character==="DK").length,3);
    assert.equal(players.find(p=>p.captain).character,"DK");
  }
  // The clubs move from Rio 2.3.0 to 2.3.2 between games. Only 2.3.2 starts a lineup with Stars by Fast Reset.
  const old = {...lineup,version:"2.3.0"};
  if (game.gameNumber===1) ensureBootSupported(old);
  else assert.throws(()=>ensureBootSupported(old),/Superstar/);
  ensureBootSupported(lineup);
  const selected = game.gameNumber===1 ? old : game.gameNumber===2 ?
    makeLineup(book,game,{...settings,version:"2.3.0",startMethod:"menu"}).lineup : lineup;
  return saveSnapshot(book,game,selected);
}

function hypotheticalEvidence(lineup,index) {
  const away = (index*11+3)%19;
  const home = away===5 ? 2 : 5;
  const shared = {
    Version:lineup.version, GameID:(0x1000000000000+index).toString(16), TagSetID:123,
    StadiumID:lineup.stadium, "Innings Selected":9, "Loaded from HUD":Number(lineup.startMethod!=="menu")
  };
  const stats = {};
  const hud = {
    "Star Skills On":1, "Mercy On":0, "Away Score":0, "Home Score":0,
    Inning:1, "Half Inning":0, "Event Num":"0a",
    "Batter Roster Loc":0,"Pitcher Roster Loc":index%3+3
  };
  for (const [team,side] of sides.entries()) {
    const label = team ? "Home" : "Away";
    const t = lineup[side];
    shared[label+" Player"] = t.player;
    shared[label+" Logo"] = stockLogos[t.logo];
    hud[label+" Port"] = t.port;
    t.players.forEach((p,i)=>{
      const key = label+" Roster "+i;
      const row = {
        Team:String(team), RosterID:i, CharID:p.character, Captain:Number(p.captain),
        Superstar:Number(p.superstar), "Batting Hand":p.battingHand, "Fielding Hand":p.fieldingHand
      };
      hud[key] = {...row,"Fielding Position":positions[p.fieldingPosition]};
      const pitcher = p.fieldingPosition===0;
      stats[key] = {
        ...row,
        "Offensive Stats":{"At Bats":4,Hits:i%4,Homeruns:0,RBI:0,"Walks (4 Balls)":0},
        "Defensive Stats":{"Pitches Thrown":pitcher ? 27 : 0,"Outs Pitched":pitcher ? 27 : 0,
          Strikeouts:pitcher ? 2 : 0}
      };
    });
  }
  const events = Array.from({length:54},(_,i)=>({
    "Event Num":i, Pitch:{}, Inning:1+Math.floor(i/6), "Half Inning":Math.floor(i/3)%2,
    "Pitcher Roster Loc":index%3+3, "Batter Roster Loc":i%9,
    "Away Score":i>=3 ? away : 0, "Home Score":i>=6 ? home : 0, RBI:0
  }));
  const report = {
    ...shared, Netplay:1, "Quitter Team":"None", "Innings Played":9,
    "Away Score":away, "Home Score":home, Events:events, "Character Game Stats":stats
  };
  const start = {...shared,...hud};
  const end = {...start,...events.at(-1),"Event Num":"53b"};
  return {start,end,report};
}

function expectedTotals(expected,batting,game,report) {
  for (const [i,side] of sides.entries()) {
    const a = report[i ? "Home Score" : "Away Score"];
    const b = report[i ? "Away Score" : "Home Score"];
    const row = expected.get(game[side]);
    row.rf+=a;
    row.ra+=b;
    row.diff+=Math.max(-10,Math.min(10,a-b));
    row[a>b ? "wins" : "losses"]++;
    row.hosted+=Number(game.host===game[side]);
    if (a>b) row.beaten.push(game[sides[1-i]]);
    game.lineup[side].players.forEach((p,n)=>{
      const season = batting.get(p.playerId) ?? {games:0,hits:0};
      season.games++;
      season.hits+=n%4;
      batting.set(p.playerId,season);
    });
  }
}

function checkTotals(book,expected,batting) {
  const rows = seriesStandings(book);
  assert.equal(rows.length,14);
  for (const row of rows) {
    const id = row.team.teamId;
    const exp = expected.get(id);
    assert.equal(exp.wins+exp.losses,39);
    assert.ok([19,20].includes(exp.hosted));
    assert.deepEqual([row.wins,row.losses,row.scored,row.allowed,row.differential],
      [exp.wins,exp.losses,exp.rf,exp.ra,exp.diff]);
    const tied = [...expected.keys()].filter(other=>other!==id && expected.get(other).wins===exp.wins);
    assert.equal(row.headToHead,tied.length ? exp.beaten.filter(other=>tied.includes(other)).length : null);
  }
  const players = totals(book);
  assert.equal(players.length,140);
  assert.equal(players.reduce((n,p)=>n+p.games,0),4914);
  for (const p of players) assert.deepEqual({games:p.games,hits:p.hits},batting.get(p.id));
}

function rejectDamage(book) {
  const duplicate = structuredClone(book);
  const rows = duplicate.games[0].lineup.away.players;
  rows[1].playerId = rows[2].playerId;
  assert.throws(()=>validate(duplicate));
  const repeated = structuredClone(book);
  repeated.games.at(-1).result.gameId = repeated.games[0].result.gameId;
  assert.throws(()=>validate(repeated));
}

function run() {
  const started = performance.now();
  let book = season();
  assert.equal(book.games.length,273);
  assert.equal(new Set(book.games.map(g=>g.seriesId)).size,91);
  assert.equal(new Set(book.games.map(g=>[g.away,g.home].sort().join())).size,91);
  const ids = book.teams.map(t=>t.league.teamId);
  const expected = new Map(ids.map(id=>[id,{wins:0,losses:0,rf:0,ra:0,diff:0,hosted:0,beaten:[]}]));
  const batting = new Map();
  let blocked=0, warnings=0, restores=0, restoreMs=0;
  const saved = [];
  for (let index=0; index<273; index++) {
    const prior = book.games.slice(index-index%3,index);
    book = prepareGame(book,index,prior);
    const game = book.games[index];
    if (game.gameNumber!==1) blocked++;
    const key = game.lineup.startMethod==="menu" ? "lineupSha256" : "hudSha256";
    const pack = {packSha256:"1".repeat(64),[key]:"2".repeat(64)};
    const {start,end,report} = hypotheticalEvidence(game.lineup,index);
    book = {...book,games:book.games.map(g=>g===game ? {...g,pack} : g)};
    book = linkGame(book,book.games[index],start);
    if ((index+1)%42===0) book = exchangeDuplicates(book,game.away,game.home);
    book = validateSnapshots(recordEvidence(book,game.id,{report,hud:end}));
    const scored = book.games[index];
    for (const side of sides) {
      const findings = reviewPitching(scored,game[side],prior);
      assert.deepEqual(findings.errors,[]);
      warnings+=findings.warnings.length;
      assert.deepEqual(scored.result.lines.filter(l=>l.teamId===game[side]).map(l=>l.id),
        game.lineup[side].players.map(p=>p.playerId));
    }
    expectedTotals(expected,batting,game,report);
    saved.push(JSON.stringify(scored));
    const tick = performance.now();
    book = validate(JSON.parse(JSON.stringify(book)));
    restoreMs+=performance.now()-tick;
    restores++;
  }
  assert.equal(blocked,182);
  assert.equal(book.games.filter(g=>g.lineup.startMethod==="menu").length,91);
  assert.equal(book.games.filter(g=>g.lineup.version==="2.3.2").length,91);
  assert.equal(book.trades.length,6);
  assert.equal(restores,273);
  book.games.forEach((g,i)=>assert.equal(JSON.stringify(g),saved[i]));
  checkTotals(book,expected,batting);
  rejectDamage(book);
  if (process.argv[2]==="--save-example") {
    book.name="Simulation only · 273 invented results";
    writeFileSync(process.argv[3],JSON.stringify(validate(book)),{flag:"wx",mode:0o600});
    console.log("Saved a simulated season backup. Never use it for league play.");
  }
  console.log("Hypothetical season passed. No game ran and no matchup was exported.");
  console.log({clubs:14,series:91,scored:book.games.length,blocked,players:batting.size,
    trades:book.trades.length,restores,warnings,bytes:Buffer.byteLength(JSON.stringify(book)),
    restoreMs:Math.round(restoreMs),totalMs:Math.round(performance.now()-started)});
}
run();
