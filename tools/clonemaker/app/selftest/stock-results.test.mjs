import test from "node:test";
import assert from "node:assert/strict";
import {enroll} from "../ui/league.mjs";
import {createSeason,saveClub,schedule,standings,trade,totals} from "../ui/league-book.mjs";
import {readStockEvidence,recordEvidence,recordStockGame,stockCharacters,stockHands,stockLogos} from "../ui/stock-results.mjs";

import {sampleSeason,makeLineup,changePlayer,saveSnapshot,validateSnapshots} from "../ui/season-match.mjs";
import {reviewPitching} from "../ui/season-series.mjs";
import {linkGame} from "../ui/season-live.mjs";
import {positions} from "../ui/rio-roster.mjs";

function club(code) {
  const team = enroll({format:"mssb-tournament-team-v1",player:code,
    rows:Array.from({length:9},(_,pos)=>({source:2,pos,captain:pos===0,star:false,label:code+pos}))},
    {displayName:code,abbreviation:code,uniformId:"road",primaryColor:"#223344",secondaryColor:"#ffaabb"});
  team.rows.forEach((r,i)=>r.number=String(i));
  return team;
}

// Synthetic decoded fields from Rio 2.3.0 MSB_StatTracker.cpp.
function fixture({rehearsal=false,reverse=false,version="2.3.0"}={}) {
  const a = club("EAS"), h = club("WES");
  const clubs = saveClub(saveClub(createSeason("Test"),a),h);
  const book = schedule(clubs,a.league.teamId,h.league.teamId,"Game three");
  const id = book.games[0].id;
  const lineup = {format:"mssb-stock-lineup-v1",bookId:book.id,gameId:id,version,
    confirmed:true,starSkills:true,mercy:false,tagSetId:rehearsal ? -1 : 123,stadium:"Mario Stadium",rehearsal};
  book.games[0].lineup = lineup;
  const shared = {Version:version,GameID:"51239b4944f74",TagSetID:lineup.tagSetId,
    "Away Logo":"DK Explorers","Home Logo":"DK Wild Ones",
    StadiumID:"Mario Stadium","Innings Selected":9,"Loaded from HUD":Number(rehearsal),
    "Away Score":14,"Home Score":1,"Away Player":"East","Home Player":rehearsal?"CPU":"West"};
  const Events = Array.from({length:54},(_,i)=>({"Event Num":i,Inning:1+Math.floor(i/6),
    "Half Inning":Math.floor(i/3)%2,"Pitcher Roster Loc":2,"Batter Roster Loc":i%9,
    "Away Score":14,"Home Score":1,RBI:0}));
  const hud = {...shared,"Star Skills On":1,"Mercy On":0,...Events.at(-1),"Event Num":"53b","Away Port":0,"Home Port":rehearsal ? 5 : 1};
  const stats = {};
  const report = {...shared,Netplay:Number(!rehearsal),"Quitter Team":"None","Innings Played":9,
    Events,"Character Game Stats":stats};
  for (const [index,label] of ["Away","Home"].entries()) {
    const t = (reverse ? [h,a] : [a,h])[index];
    const players = t.rows.map((r,i)=>{
      const key = label+" Roster "+i;
      const row = {Team:String(index),RosterID:i,CharID:"DK",Captain:Number(i===0),Superstar:0,
        "Batting Hand":"Left","Fielding Hand":i===2?"Left":"Right"};
      hud[key] = {...row,"Fielding Position":["1B","C","P","2B","3B","SS","LF","CF","RF"][i]};
      stats[key] = {...row,"Offensive Stats":{"At Bats":4,Hits:i%3,Homeruns:0,RBI:0,"Walks (4 Balls)":1},
        "Defensive Stats":{"Outs Pitched":i===2?27:0,"Pitches Thrown":i===2?101:0,Strikeouts:i===2?4:0}};
      return {playerId:r.playerId,displayName:r.label,number:r.number,sourceCharId:2,character:"DK",
        battingHand:"Left",fieldingHand:row["Fielding Hand"],fieldingPosition:i,captain:i===0,superstar:false};
    });
    lineup[label.toLowerCase()] = {teamId:t.league.teamId,player:shared[label+" Player"],
      logo:35-index,port:hud[label+" Port"],players};
  }
  return {book,id,lineup,report,hud};
}

// These tests check how one report is read. season-credit.test.mjs checks which official games may count.
const record = f => recordEvidence(f.book,f.id,f);

test("P1 Away and repeated DKs retain raw runs, slot stats and original ownership after a trade",()=>{
  assert.equal(stockCharacters.length,54);
  assert.deepEqual(stockHands,["Right","Left"]);
  const f = fixture();
  const {away,home} = f.lineup;
  f.book = trade(f.book,away.teamId,2,home.teamId,1);
  const before = JSON.stringify(f);
  const scored = record(f);
  assert.equal(JSON.stringify(f),before);
  const result = scored.games[0].result;
  assert.equal(result.gameId,"51239b4944f74");
  assert.equal(result.away,14);
  assert.equal(result.lines.length,18);
  assert.deepEqual(result.lines.slice(0,3).map(p=>p.hits),[0,1,2]);
  assert.equal(result.lines[2].id,away.players[2].playerId);
  assert.equal(result.lines[2].teamId,away.teamId);
  assert.equal(result.lines[2].pitches,101);
  assert.equal(result.lines[2].outs,27);
  assert.equal(result.lines[2].strikeouts,4);
  assert.throws(()=>record({...f,book:scored}),/unplayed/);
});

test("explicit reversed clubs follow scheduled sides",()=>{
  const f = fixture({reverse:true});
  const result = record(f).games[0].result;
  assert.deepEqual([result.away,result.home],[1,14]);
  assert.equal(result.lines[0].id,f.lineup.home.players[0].playerId);
});

test("untagged rehearsals stay out of official totals",()=>{
  const f = fixture({rehearsal:true});
  const scored = record(f);
  assert.equal(scored.games[0].result.rehearsal,true);
  assert.deepEqual(totals(scored),[]);
  assert.deepEqual(standings(scored),standings(f.book));
});

test("walk-off requires evidence for the final score change",()=>{
  const f = fixture();
  f.report["Home Score"] = 15;
  f.hud["Home Score"] = f.report.Events.at(-1)["Home Score"] = 14;
  assert.throws(()=>record(f),/score/);
  f.report.Events.at(-1).RBI = 1;
  assert.equal(record(f).games[0].result.home,15);
});

for (const [name,change] of Object.entries({
  confirmation:f=>f.lineup.confirmed=false,
  version:f=>f.hud.Version="2.2.0",
  logo:f=>f.report["Away Logo"]="DK Kongs",
  starSkills:f=>f.hud["Star Skills On"]=0,
  mercy:f=>f.hud["Mercy On"]=1,
  guest:f=>f.hud.GameID="ff",
  zero:f=>f.report.GameID=f.hud.GameID="0",
  mode:f=>f.report.TagSetID=f.hud.TagSetID=-1,
  offline:f=>f.report.Netplay=0,
  stadium:f=>f.report.StadiumID="Yoshi Park",
  innings:f=>f.report["Innings Selected"]=3,
  quitter:f=>f.report["Quitter Team"]="Away",
  missing:f=>f.report.Events.splice(2,1),
  late:f=>f.report.Events[0].Inning=9,
  skippedHalf:f=>f.report.Events[2].Inning=2,
  regressed:f=>f.report.Events[4]["Half Inning"]=0,
  stale:f=>f.hud["Event Num"]="52b",
  incomplete:f=>f.hud["Event Num"]="53a",
  port:f=>f.hud["Away Port"]=1,
  username:f=>f.report["Home Player"]="East",
  score:f=>f.report["Away Score"]=1,
  side:f=>f.hud["Away Roster 2"].Team="1",
  slot:f=>f.hud["Away Roster 2"].RosterID=3,
  hand:f=>f.report["Character Game Stats"]["Away Roster 2"]["Fielding Hand"]="Right",
  captain:f=>f.hud["Away Roster 0"].Captain=0,
  source:f=>f.lineup.away.players[0].sourceCharId=3,
  duplicate:f=>f.lineup.away.players[1].playerId=f.lineup.away.players[2].playerId,
  pitches:f=>f.report["Character Game Stats"]["Away Roster 2"]["Defensive Stats"]["Pitches Thrown"]=-1,
  stats:f=>f.report["Character Game Stats"]["Away Roster 2"]["Offensive Stats"].Hits=-1
})) test("rejects "+name+" drift",()=>{
  const f = fixture();
  change(f);
  assert.throws(()=>record(f));
  assert.equal(f.book.games[0].result,undefined);
});

test("CPU input 4 resolves to output 5 only on a local file start",()=>{
  const f = fixture({rehearsal:true});
  f.lineup.home.port = 4;
  assert.equal(record(f).games[0].result.rehearsal,true);
  f.hud["Home Port"] = 4;
  assert.throws(()=>record(f),/port/);
  f.hud["Home Port"] = 5;
  f.report.Netplay=1;
  assert.throws(()=>record(f),/port/);
  f.report.Netplay=0;
  f.report["Loaded from HUD"]=f.hud["Loaded from HUD"]=0;
  assert.throws(()=>record(f),/port/);
});

test("requested Star missing from both outputs stops import",()=>{
  const f = fixture({rehearsal:true});
  f.lineup.away.players[2].superstar=true;
  assert.throws(()=>record(f),/Superstar mismatch at Away Roster 2/);
});

test("a matching intermediate post-play frame cannot complete a game without mercy",()=>{
  const f = fixture();
  f.hud.Inning=f.report.Events.at(-1).Inning=f.report["Innings Played"]=3;
  assert.throws(()=>record(f),/final decoded HUD/);
});

function seriesFixture({menu,practice=false,previous}={}) {
  let book=previous ?? sampleSeason();
  const index=previous ? 1 : 0;
  const game=book.games[index], id=game.id;
  const settings={rehearsal:practice,tagSetId:practice ? -1 : 123,starSkills:true,mercy:false,
    stadium:book.venues[game.venueTeam].stadium,...(menu ? {startMethod:"menu"} : {})};
  const {report,hud}=fixture({rehearsal:practice});
  for (const side of ["home","away"]) {
    const team=book.teams.find(t=>t.league.teamId===game[side]);
    if (team.player==="Summit") book=changePlayer(book,game[side],4,{captain:true});
    book=changePlayer(book,game[side],2+index,{position:0});
    if (previous && game[side]===previous.games[0].home) book=changePlayer(book,game[side],6,{star:true});
    settings[side]={player:team.player,port:Number(game[side]!==game.host),logo:team.player==="Summit"?32:0};
  }
  const {lineup}=makeLineup(book,game,settings);
  book=saveSnapshot(book,game,lineup);
  const key=menu?"lineupSha256":"hudSha256";
  book.games[index].pack={packSha256:"a".repeat(64),[key]:"b".repeat(64)};
  for (const obj of [report,hud]) {
    obj.GameID="fd1234567890"+index;
    obj["Loaded from HUD"]=Number(!menu);
    obj.StadiumID=lineup.stadium;
    obj.Version=lineup.version;
  }
  for (const e of report.Events) {
    e.Pitch={};
    e["Pitcher Roster Loc"]=2+index;
    if (!e["Event Num"]) e["Away Score"]=e["Home Score"]=0;
  }
  hud["Pitcher Roster Loc"]=2+index;
  for (const label of ["Away","Home"]) {
    const side=lineup[label.toLowerCase()];
    hud[label+" Port"]=side.port;
    hud[label+" Logo"]=report[label+" Logo"]=stockLogos[side.logo];
    hud[label+" Player"]=report[label+" Player"]=side.player;
    side.players.forEach((p,i)=>{
      const key=label+" Roster "+i, stats=report["Character Game Stats"][key];
      for (const row of [hud[key],stats]) Object.assign(row,{CharID:p.character,Captain:Number(p.captain),
        Superstar:Number(p.superstar),"Batting Hand":p.battingHand,"Fielding Hand":p.fieldingHand});
      hud[key]["Fielding Position"]=positions[p.fieldingPosition];
      stats["Defensive Stats"]={"Pitches Thrown":p.fieldingPosition===0?27:0,
        "Outs Pitched":p.fieldingPosition===0?27:0,Strikeouts:0};
    });
  }
  const start={...hud,...report.Events[0],"Event Num":"0a"};
  book=linkGame(book,book.games[index],start);
  return {book,id,report,hud};
}

test("series menu results require native Stars, no Star relief and an exact linked report",()=>{
  const previous=record(seriesFixture());
  const f=seriesFixture({previous,menu:true});
  const game=f.book.games[1];
  const side=game.home===previous.games[0].home ? "Home" : "Away";
  const key=side+" Roster 6";
  const result=validateSnapshots(record(f)).games[1].result;
  assert.equal(f.hud[key].Superstar,1);
  assert.equal(result.lines.length,18);
  for (const change of [x=>delete x.book.games[1].liveId,x=>delete x.book.games[1].pack,
    x=>x.hud["Loaded from HUD"]=x.report["Loaded from HUD"]=1,
    x=>x.report["Loaded from HUD"]=1,x=>x.report.Netplay=0,
    x=>x.hud.GameID=x.report.GameID="d4",x=>x.report.Events[0]["Batter Roster Loc"]=1,
    x=>x.report.Events[0]["Pitcher Roster Loc"]=0,x=>x.report.Events[side==="Home"?1:3]["Pitcher Roster Loc"]=6,
    x=>x.report["Character Game Stats"][key]["Defensive Stats"]["Pitches Thrown"]=1,
    x=>x.hud[key]["Fielding Position"]="P",x=>x.report["Character Game Stats"][key]["Defensive Stats"]["Outs Pitched"]=1,
    x=>x.report["Character Game Stats"][key].Superstar=0,x=>x.hud[key].Superstar=0]) {
    const bad=structuredClone(f);
    change(bad);
    assert.throws(()=>record(bad));
  }
});

test("one report cannot record an official Fast Reset game",()=>{
  const f=seriesFixture();
  assert.throws(()=>recordStockGame(f.book,f.id,f),/both streamers/);
  const practice=seriesFixture({practice:true});
  assert.equal(recordStockGame(practice.book,practice.id,practice).games[0].result.rehearsal,true);
});

test("only offline file practice can skip a series link and never enters standings",()=>{
  for (const menu of [false,true]) {
    const f=seriesFixture({menu,practice:true});
    assert.equal(record(f).games[0].result.rehearsal,true);
    const wrong=structuredClone(f);
    wrong.hud["Loaded from HUD"]=wrong.report["Loaded from HUD"]=Number(menu);
    assert.throws(()=>record(wrong),/start method/);
    delete f.book.games[0].liveId;
    delete f.book.games[0].pack;
    if (menu) assert.throws(()=>record(f),/Link/);
    else {
      const scored=validateSnapshots(record(f));
      assert.deepEqual(totals(scored),[]);
      assert.deepEqual(standings(scored),standings(f.book));
      f.report.Netplay=1;
      assert.throws(()=>record(f),/Link/);
    }
  }
});

function changePitcher(f,side,relief,returnStarter=false) {
  const g=f.book.games.find(x=>x.id===f.id);
  const team=g.lineup[side], half=side==="home"?0:1;
  const starter=team.players.findIndex(p=>p.fieldingPosition===0);
  const label=half?"Away":"Home";
  const arm=i=>f.report["Character Game Stats"][label+" Roster "+i]["Defensive Stats"];
  const plays=f.report.Events.filter(e=>e["Half Inning"]===half);
  const changed=plays.slice(3,returnStarter?6:undefined);
  for (const e of changed) e["Pitcher Roster Loc"]=relief;
  delete changed[1].Pitch;
  arm(starter)["Pitches Thrown"]=arm(starter)["Outs Pitched"]=27-changed.length;
  arm(relief)["Pitches Thrown"]=changed.length-1;
  arm(relief)["Outs Pitched"]=changed.length;
  if (!returnStarter) {
    f.hud[label+" Roster "+starter]["Fielding Position"]=positions[team.players[relief].fieldingPosition];
    f.hud[label+" Roster "+relief]["Fielding Position"]="P";
  }
  f.hud["Pitcher Roster Loc"]=f.report.Events.at(-1)["Pitcher Roster Loc"];
  return team;
}

test("stock events preserve both pitching orders, skip pickoffs in pitch counts and flag unknown fatigue",()=>{
  const f=seriesFixture();
  const home=changePitcher(f,"home",6);
  const g=record(f).games[0];
  assert.deepEqual(g.pitching[g.home],[
    {playerId:home.players[2].playerId,firstEvent:0,pitches:3,outs:3},
    {playerId:home.players[6].playerId,firstEvent:6,pitches:23,outs:24}
  ]);
  assert.deepEqual(g.pitching[g.away],[{playerId:g.lineup.away.players[2].playerId,firstEvent:3,pitches:27,outs:27}]);
  const {errors,warnings}=reviewPitching(g,g.home);
  assert.deepEqual(errors,[]);
  assert.match(warnings.join(),/3 outs.*tired/);
  assert.deepEqual(reviewPitching(g,g.away).warnings,[]);
  f.report["Character Game Stats"]["Home Roster 6"]["Defensive Stats"]["Pitches Thrown"]++;
  assert.throws(()=>record(f),/totals/);
});

test("re-entry is rejected for league play and preserved for practice with no invented stint outs",()=>{
  for (const practice of [false,true]) {
    const f=seriesFixture({practice});
    const away=changePitcher(f,"away",6,true);
    if (!practice) {
      assert.throws(()=>record(f),/re-entry/);
      continue;
    }
    const g=record(f).games[0];
    const order=g.pitching[g.away];
    assert.deepEqual(order.map(s=>s.playerId),[2,6,2].map(i=>away.players[i].playerId));
    assert.deepEqual(order.map(s=>s.pitches),[3,2,21]);
    assert.deepEqual(order.map(s=>s.outs),[undefined,3,undefined]);
    assert.match(reviewPitching(g,g.away).errors.join(),/re-entry/);
  }
});

test("a Superstar reliever is a league violation even when the practice report is retained",()=>{
  const previous=record(seriesFixture());
  for (const practice of [false,true]) {
    const f=seriesFixture({previous,menu:true,practice});
    const team=changePitcher(f,"away",6);
    assert.equal(team.players[6].superstar,true);
    if (!practice) assert.throws(()=>record(f),/superstar/i);
    else {
      const g=record(f).games[1];
      assert.equal(g.result.rehearsal,true);
      assert.match(reviewPitching(g,g.away,previous.games).errors.join(),/superstar/);
    }
  }
});

test("standalone evidence checks the same pitching order and stat lines before sharing",()=>{
  const f=seriesFixture();
  changePitcher(f,"home",6);
  const {id,away,home,lineup,liveId,pack}=f.book.games[0];
  const game={id,away,home,lineup,liveId,pack,seriesId:true};
  const standalone=readStockEvidence(game,f);
  const saved=record(f).games[0];
  assert.deepEqual(standalone.result,saved.result);
  assert.deepEqual(standalone.pitching,saved.pitching);
  f.report["Character Game Stats"]["Home Roster 0"]["Offensive Stats"].Hits=100;
  assert.throws(()=>readStockEvidence(game,f));
});
