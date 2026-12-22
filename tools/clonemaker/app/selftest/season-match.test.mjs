import {test} from "node:test";
import assert from "node:assert/strict";
import {setHands,rotateReserve,proposeTrade,executeTrade,validateBook} from "../ui/league-book.mjs";
import {startingHud,ensureBootSupported} from "../ui/stock-hud.mjs";
import {sampleSeason,carrySeason,makeLineup,saveSnapshot,validateSnapshots,changePlayer,currentLineup,checkMatchup} from "../ui/season-match.mjs";
import {resolveStockArt,profileKey} from "../ui/season-art.mjs";

const options={tagSetId:-1,stadium:"DK Jungle",rehearsal:true,mercy:false,starSkills:true,
  away:{port:0,logo:32,player:"Summit"},home:{port:5,logo:0,player:"CPU"}};
function fixture() {
  const book=sampleSeason();
  const game=book.games[0];
  const {lineup}=makeLineup(book,game,options);
  const saved=saveSnapshot(book,game,lineup);
  return {book:saved,g:saved.games[0],lineup};
}

test("real UI sample confirms two distinct rosters with 18 active IDs and two reserves",()=>{
  const {book,g,lineup}=fixture();
  assert.equal(currentLineup(book,g),lineup);
  const all=[...lineup.away.players,...lineup.home.players];
  assert.equal(new Set(all.map(p=>p.playerId)).size,18);
  assert.equal(Object.keys(book.reserves).length,2);
  assert.deepEqual(all.filter(p=>p.character==="DK").map(p=>p.number),["7","24","51","19","63"]);
  assert.deepEqual(lineup.away.players.filter(p=>p.character==="DK").map(p=>p.fieldingHand),["Right","Left","Right"]);
  const hud=startingHud(lineup);
  assert.equal(hud["Home Port"],5);
  assert.equal(hud["Away Roster 2"].CharID,2);
  assert.equal(hud["Away Roster 2"]["Fielding Hand"],1);
  assert.equal(hud["Home Roster 1"].CharID,2);
  assert.equal(hud.TagSetID,-1);
  assert.equal(hud["Innings Selected"],9);
  assert.equal(ensureBootSupported(lineup),lineup);
});

test("moving identical players invalidates export, keeps identities and frozen evidence intact",()=>{
  const {book,g,lineup}=fixture();
  const a=lineup.away.players[2];
  let next=changePlayer(book,g.away,2,{order:0,position:6});
  assert.equal(next.teams[0].rows[0].playerId,a.playerId);
  assert.equal(next.teams[0].rows[0].pos,6);
  assert.equal(next.teams[0].rows[6].pos,2);
  assert.throws(()=>currentLineup(next,g),/clubs changed/);
  assert.equal(g.lineup.away.players[2].playerId,a.playerId);
  const renewed=makeLineup(next,g,options).lineup;
  assert.equal(renewed.away.players[0].playerId,a.playerId);
  assert.equal(renewed.away.players[0].fieldingHand,"Left");
  next=saveSnapshot(next,g,renewed);
  assert.equal(validateSnapshots(next),next);
  assert.throws(()=>currentLineup(setHands(next,a.playerId,1,1),next.games[0]),/clubs changed/);
  assert.throws(()=>currentLineup(rotateReserve(next,g.away,0),next.games[0]),/clubs changed/);
});

test("same-character trade keeps personal art and changes club layer",()=>{
  const {book,g,lineup}=fixture();
  const a=lineup.away.players[2].playerId,h=lineup.home.players[1].playerId;
  const proposal=proposeTrade(book,[{from:g.away,to:g.home,playerId:a},{from:g.home,to:g.away,playerId:h}]);
  const swapped=executeTrade(proposal,proposal.proposals[0].id);
  assert.equal(swapped.hands[a].field,1);
  const map=new Map([
    [profileKey("player",a,2),{"t00_8x8.png":"AAAA"}],
    [profileKey("shared",g.away,2),{"t01_8x8.png":"BBBB"}],
    [profileKey("shared",g.home,2),{"t01_8x8.png":"CCCC"}]]);
  const old=resolveStockArt(lineup,book,map);
  const next=makeLineup(swapped,g,options).lineup;
  const actual=resolveStockArt(next,swapped,map);
  assert.deepEqual(old[a].individual,actual[a].individual);
  assert.deepEqual(actual[h].individual,{});
  assert.deepEqual(actual[a].kit,old[h].kit);
  assert.deepEqual(actual[h].kit,old[a].kit);
  assert.equal(next.home.players[1].playerId,a);
  assert.equal(lineup.away.players[2].playerId,a);
  assert.equal(validateSnapshots(swapped),swapped);
});

test("uncertain game mode, missing history, incorrect park and stars stop the setup",()=>{
  const {book,g}=fixture();
  const run=opts=>makeLineup(book,g,{...options,...opts});
  assert.throws(()=>run({stadium:"Wario Palace"}),/stadium/);
  assert.throws(()=>run({tagSetId:42}),/mode/);
  assert.throws(()=>run({rehearsal:false}),/mode/);
  assert.throws(()=>makeLineup(book,book.games[1],options),/earlier/);
  assert.throws(()=>makeLineup(changePlayer(book,g.away,2,{star:true}),g,options),/superstar/);
  assert.throws(()=>run({home:{...options.home,port:0}}),/port/);
  assert.doesNotThrow(()=>run({rehearsal:false,tagSetId:42,home:{player:"Harbor",port:0,logo:0},away:{player:"Summit",port:1,logo:32}}));
});

test("backups cannot silently reconnect the wrong season, player or character",()=>{
  const {book,g,lineup}=fixture();
  const record={format:"mssb-stock-matchup-v1",hudSha256:"a".repeat(64),packSha256:"b".repeat(64),lineup};
  assert.equal(checkMatchup(record),record);
  assert.throws(()=>checkMatchup({...record,designs:{}}));
  assert.throws(()=>checkMatchup({...record,hudSha256:"z".repeat(64)}));
  for (const change of [l=>l.gameId=book.games[1].id,l=>l.bookId=g.id,
    l=>l.away.players[2].playerId=g.id,l=>l.home.players[0].character="DK"]) {
    const bad=structuredClone(book);
    change(bad.games[0].lineup);
    assert.throws(()=>validateSnapshots(validateBook(bad)));
  }
  const rollover=carrySeason(book,"Next draft");
  assert.equal(rollover.games.length,0);
  assert.equal(rollover.locked,false);
  assert.notEqual(rollover.id,book.id);
  assert.equal(rollover.teams[0].rows[2].playerId,lineup.away.players[2].playerId);
  assert.deepEqual(rollover.reserves,book.reserves);
});

import {linkGame} from "../ui/season-live.mjs";
import {stockLogos} from "../ui/stock-results.mjs";
import {positions} from "../ui/rio-roster.mjs";

function snapshotAtStart(l) {
  const h={GameID:"1234abc",Version:l.version,TagSetID:l.tagSetId,"Innings Selected":9,
    "Loaded from HUD":Number(l.startMethod!=="menu"),"Star Skills On":Number(l.starSkills),"Mercy On":Number(l.mercy),
    Inning:1,"Half Inning":0,"Event Num":"0a","Batter Roster Loc":0,
    "Pitcher Roster Loc":l.home.players.findIndex(p=>p.fieldingPosition===0)};
  h.StadiumID=l.stadium;
  for (const label of ["Away","Home"]) {
    const side=l[label.toLowerCase()];
    h[label+" Logo"]=stockLogos[side.logo];
    h[label+" Port"]=side.port;
    h[label+" Player"]=side.player;
    h[label+" Score"]=0;
    for (const [i,p] of side.players.entries()) {
      h[label+" Roster "+i]={CharID:p.character,"Fielding Hand":p.fieldingHand,Team:label==="Away"?"0":"1",
        RosterID:i,Superstar:Number(p.superstar),Captain:Number(p.captain),
        "Batting Hand":p.battingHand,"Fielding Position":positions[p.fieldingPosition]};
    }
  }
  return h;
}

test("link the observed game ID at 0a and freeze that lineup until a result or explicit abort",()=>{
  const {book,g,lineup}=fixture();
  const hud=snapshotAtStart(lineup);
  assert.throws(()=>linkGame(book,g,hud),/built/);
  g.pack={packSha256:"8".repeat(64),hudSha256:"1".repeat(64)};
  const linked=linkGame(book,g,hud);
  assert.equal(linked.games[0].liveId,hud.GameID);
  assert.equal(validateSnapshots(linked),linked);
  assert.throws(()=>saveSnapshot(linked,linked.games[0],lineup),/live game/);
  for (const change of [h=>h.GameID=lineup.startGameId,h=>h["Loaded from HUD"]=0,
    h=>h["Batter Roster Loc"]=1,h=>h["Pitcher Roster Loc"]=3,h=>h["Event Num"]="1a",h=>h["Home Port"]=4,h=>h["Home Score"]=1,
    h=>h["Away Roster 2"]["Fielding Hand"]="Right",h=>h["Home Roster 3"]["Fielding Position"]="P"]) {
    const bad=structuredClone(hud);
    change(bad);
    assert.throws(()=>linkGame(book,g,bad));
  }
});

test("reject swapping two identical characters across clubs in an old matchup",()=>{
  const {book,lineup}=fixture();
  const a=lineup.away.players[4],b=lineup.home.players[1];
  assert.equal(a.character,b.character);
  [a.playerId,b.playerId]=[b.playerId,a.playerId];
  assert.throws(()=>validateSnapshots(book),/owner/);
});

test("confirm again after a trade but retain an already linked game",()=>{
  const {book,g,lineup}=fixture();
  g.pack={packSha256:"8".repeat(64),hudSha256:"1".repeat(64)};
  const hud=snapshotAtStart(lineup);
  const trade=source=>{
    const p=proposeTrade(source,[{from:g.away,to:g.home,playerId:lineup.away.players[2].playerId},
      {from:g.home,to:g.away,playerId:lineup.home.players[1].playerId}]);
    return executeTrade(p,p.proposals[0].id);
  };
  const next=trade(book);
  assert.throws(()=>linkGame(next,next.games[0],hud),/clubs changed/);
  assert.equal(validateSnapshots(trade(linkGame(book,g,hud))).games[0].liveId,hud.GameID);
});

test("menu link requires matching fingerprints, opening slots and decoded flags after reordering",()=>{
  let book=sampleSeason();
  const game=book.games[0], settings={...options,startMethod:"menu"};
  assert.throws(()=>makeLineup(book,game,settings),/last copy/);
  book=changePlayer(book,game.away,4,{captain:true});
  book=changePlayer(book,game.away,2,{order:0});
  book=changePlayer(book,game.home,3,{position:0});
  const {lineup}=makeLineup(book,game,settings);
  book=saveSnapshot(book,game,lineup);
  const g=book.games[0];
  const hud=snapshotAtStart(lineup);
  assert.equal(hud["Pitcher Roster Loc"],3);
  assert.equal(hud["Away Roster 0"]["Fielding Hand"],"Left");
  g.pack={packSha256:"1".repeat(64),hudSha256:"2".repeat(64)};
  assert.throws(()=>linkGame(book,g,hud),/fingerprints/);
  assert.throws(()=>validateSnapshots(book),/fingerprints/);
  g.pack={packSha256:"1".repeat(64),lineupSha256:"2".repeat(64)};
  const doc={format:"mssb-stock-matchup-v1",lineup,...g.pack};
  assert.equal(checkMatchup(doc),doc);
  assert.throws(()=>checkMatchup({...doc,hudSha256:"3".repeat(64)}));
  const linked=linkGame(book,g,hud);
  assert.equal(validateSnapshots(JSON.parse(JSON.stringify(linked))).games[0].liveId,hud.GameID);
  for (const change of [h=>h["Loaded from HUD"]=1,h=>h["Batter Roster Loc"]=2,h=>h["Pitcher Roster Loc"]=0,
    h=>h.TagSetID=55,h=>h["Mercy On"]=1,h=>h["Star Skills On"]=0,h=>h["Event Num"]="0b",
    h=>h["Away Roster 0"].Superstar=1,h=>h["Away Roster 0"]["Fielding Hand"]="Right",
    h=>h["Home Roster 0"]["Fielding Position"]="P"]) {
    const bad=structuredClone(hud);
    change(bad);
    assert.throws(()=>linkGame(book,g,bad));
  }
});

test("series restore rejects a classic result without evidence and gaps in official scores",()=>{
  const {book,g,lineup}=fixture();
  const lines=["away","home"].flatMap(side=>lineup[side].players.map(p=>({
    id:p.playerId,teamId:g[side],name:p.displayName,number:p.number,
    ab:1,hits:0,hr:0,rbi:0,walks:0,outs:0,strikeouts:0
  })));
  const result={gameId:"abc",away:4,home:2,lines};
  const missing=structuredClone(book);
  delete missing.games[0].lineup;
  missing.games[0].result={...result,nativeDraft:true};
  assert.throws(()=>validateBook(missing),/original stock lineup/);
  assert.throws(()=>validateSnapshots(missing),/original lineup/);
  g.result={...result,stock:true,rehearsal:true};
  const partial=validateSnapshots(validateBook(JSON.parse(JSON.stringify(book))));
  const second=partial.games[1];
  second.lineup={...lineup,away:lineup.home,home:lineup.away,gameId:second.id,
    startGameId:lineup.startGameId==="abc2" ? "abc3" : "abc2"};
  second.tradeCount=0;
  second.result={...result,gameId:"abc4",stock:true,rehearsal:false,lines:lines.slice(9).concat(lines.slice(0,9))};
  assert.throws(()=>validateBook(partial),/earlier game/);
  second.result.rehearsal=true;
  const first=partial.games[0];
  first.lineup.rehearsal=first.result.rehearsal=false;
  first.lineup.tagSetId=42;
  first.lineup.home={...first.lineup.home,player:"Harbor",port:1};
  first.liveId=first.result.gameId=lineup.startGameId==="abc" ? "abc1" : "abc";
  first.pack={packSha256:"1".repeat(64),hudSha256:"2".repeat(64)};
  partial.games.reverse();
  assert.equal(validateSnapshots(validateBook(partial)),partial);
});
