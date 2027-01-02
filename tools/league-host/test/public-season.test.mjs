import test from "node:test";
import assert from "node:assert/strict";
import {clone,example} from "./help.mjs";
import {publicSeason} from "../src/public-season.mjs";
import {Refused,checkSeason} from "../src/check.mjs";
import * as sync from "../scripts/sync-rules.mjs";

const strings=(x,out=[])=>{
  if (typeof x==="string") out.push(x);
  else if (x && typeof x==="object") for (const [k,v] of Object.entries(x)) { out.push(k); strings(v,out); }
  return out;
};

test("the public copy of the example passes the server's check",()=>{
  const s=checkSeason(publicSeason(example()));
  assert.equal(s.clubs.length,6);
  assert.equal(s.games.filter(g=>g.result).length,30);
});

test("private parts of a backup never reach the public copy",()=>{
  const book=example(), text=JSON.stringify(publicSeason(book));
  const practice=book.games.find(g=>g.result?.rehearsal);
  assert.ok(practice,"the example needs a practice game");
  const secret=[
    ...book.games.flatMap(g=>[g.liveId,g.result?.gameId,g.lineup?.startGameId,g.pack?.packSha256,g.pack?.lineupSha256]),
    ...book.proposals.map(p=>p.id), ...book.teams.map(t=>t.player)
  ].filter(Boolean);
  assert.ok(secret.length>60);
  for (const value of secret) assert.ok(!text.includes(value),"leaked "+value);
  for (const word of ["proposals","pending","vetoed","discardedGameIds","bowserId","pack","liveId","textures","rehearsal","port"])
    assert.ok(!strings(publicSeason(book)).includes(word),"leaked "+word);
  // The traded players of open and refused agreements stay where they are.
  assert.equal(publicSeason(book).trades.length,1);
});

test("a field that nobody has thought of yet stays private",()=>{
  const book=example();
  book.diary="TOP SECRET";
  book.teams[0].art="TOP SECRET";
  book.teams[0].league.phone="TOP SECRET";
  book.teams[0].rows[0].textures={a:"TOP SECRET"};
  book.reserves[book.teams[0].league.teamId].note="TOP SECRET";
  book.venues[book.teams[0].league.teamId].note="TOP SECRET";
  book.games[0].note="TOP SECRET";
  book.games[0].result.note="TOP SECRET";
  book.games[0].result.lines[0].note="TOP SECRET";
  book.trades[0].note="TOP SECRET";
  book.trades[0].moves[0].note="TOP SECRET";
  assert.ok(!JSON.stringify(publicSeason(book)).includes("TOP SECRET"));
});

test("Rio usernames only on request",()=>{
  const s=checkSeason(publicSeason(example(),{rioNames:true}));
  assert.equal(s.clubs[0].rioName,example().teams[0].player);
  assert.equal(publicSeason(example()).clubs[0].rioName,undefined);
});

test("a practice game in a series shows as not played, another one not at all",()=>{
  const book=example(), practice=book.games.find(g=>g.result?.rehearsal);
  assert.equal(publicSeason(book).games.find(g=>g.id===practice.id).result,undefined);
  for (const key of ["seriesId","week","gameNumber","seriesLength","playoff","host","venueTeam"]) delete practice[key];
  assert.equal(publicSeason(book).games.find(g=>g.id===practice.id),undefined);
});

test("the server's check refuses a whole backup and unknown fields",()=>{
  assert.throws(()=>checkSeason(example()),Refused);
  const s=publicSeason(example());
  for (const change of [
    x=>{x.liveId="1";}, x=>{x.clubs[0].artwork={};}, x=>{x.players[0].email="a";}, x=>{x.games[0].pack={};},
    x=>{x.games[0].result.gameId="1";}, x=>{x.trades[0][0].status="pending";}, x=>{x.clubs[0].lineup[0].note="";}
  ]) {
    const bad=clone(s);
    change(bad);
    assert.throws(()=>checkSeason(bad),/not part of the public format/);
  }
});

test("the server's check refuses values that do not fit",()=>{
  const s=publicSeason(example());
  for (const [name,change] of Object.entries({
    "color":x=>{x.clubs[0].primary="red;background:url(//x)";},
    "code":x=>{x.clubs[0].code="<b>";},
    "same code":x=>{x.clubs[0].code=x.clubs[1].code;},
    "player twice":x=>{x.clubs[0].bench=x.clubs[1].bench;},
    "unknown player":x=>{x.games[0].result.lines[0][0]=9999;},
    "negative stat":x=>{x.games[0].result.lines[0][3]=-1;},
    "fraction":x=>{x.games[0].result.lines[0][3]=1.5;},
    "more hits than at bats":x=>{x.games[0].result.lines[0][4]=x.games[0].result.lines[0][3]+1;},
    "17 lines":x=>{x.games[0].result.lines.pop();},
    "one club against itself":x=>{x.games[0].away=x.games[0].home;},
    "long name":x=>{x.players[0].name="x".repeat(65);},
    "control character":x=>{x.players[0].name="a\u0000b";},
    "fielding position":x=>{x.clubs[0].lineup[0].fieldingPos=9;},
    "hand":x=>{x.players[0].battingHand=2;},
    "prototype":x=>{x.clubs[0].stadium=JSON.parse('{"kind":"fixed","name":"Mario Stadium","__proto__":{"a":1}}');},
    "other format":x=>{x.format="mssb-league-public-v2";},
    "trade with a stranger":x=>{x.trades[0][0].to="43e4590f-a1a2-4848-8b42-b37d1072d947";}
  })) {
    const bad=clone(s);
    change(bad);
    assert.throws(()=>checkSeason(bad),Refused,name);
  }
});

test("Rio's own numbers may travel along",()=>{
  const s=publicSeason(example());
  const dk=s.players.find(p=>p.charId===2);
  s.clubs[0].rio={team_id:12};
  dk.rio={league_character_id:340,char_id:2,copy_num:2};
  checkSeason(s);
  dk.rio.char_id=3;
  assert.throws(()=>checkSeason(s),/another character/);
});

test("the copied app rules are up to date",{skip:!sync.hasApp() && "only inside the Front Office repository"},async()=>{
  assert.equal(sync.current(),await sync.bundle(),"Run npm run sync-rules.");
});
