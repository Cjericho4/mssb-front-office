import test from "node:test";
import assert from "node:assert/strict";
import {validateLineup,ensureBootSupported,startingHud,validateStartingHud,stockStadiums} from "../ui/stock-hud.mjs";
import {stockCharacters} from "../ui/stock-results.mjs";

function lineup() {
  const side = (player,port,logo) => ({player,port,logo,teamId:player,
    players:[2,3,2,39,2,1,40,5,6].map((sourceCharId,i)=>({
      playerId:player+i,sourceCharId,character:stockCharacters[sourceCharId],
      fieldingPosition:(i+3)%9,battingHand:"Left",fieldingHand:i===6?"Left":"Right",
      captain:i===0,superstar:i===2
    }))});
  return {format:"mssb-stock-lineup-v1",bookId:"spring",gameId:"third",confirmed:true,
    version:"2.3.0",startGameId:"abcdef1234567",tagSetId:321,rehearsal:false,
    stadium:"Mario Stadium",starSkills:true,mercy:false,
    away:side("EAS",0,35),home:side("WES",1,34)};
}

test("both peers obtain the same clean nine-inning HUD with exact batting slots",()=>{
  const l = lineup();
  const before = JSON.stringify(l);
  const hud = startingHud(l);
  assert.equal(JSON.stringify(startingHud(JSON.parse(before))),JSON.stringify(hud));
  assert.equal(before,JSON.stringify(l));
  assert.equal(hud.GameID,l.startGameId);
  assert.equal(hud.TagSetID,321);
  assert.equal(hud["Event Num"],"0a");
  assert.equal(hud["Innings Selected"],9);
  assert.equal(hud["First Batting Team"],0);
  assert.equal(hud["Pitcher Roster Loc"],6);
  assert.equal(hud["Star Skills On"],1);
  assert.equal(hud["Mercy On"],0);
  assert.equal(hud["Away Logo"],35);
  assert.equal(hud["Home Logo"],34);
  assert.equal(hud.StadiumID,0);
  assert.equal(Object.keys(hud).some(k => k.startsWith("Runner")),false);
  for (const [team,label] of ["Away","Home"].entries()) {
    assert.equal(hud[label+" Batter Roster Loc"],0);
    assert.deepEqual(hud[label+" Inning Scores"],[0]);
    for (let i=0;i<9;i++) assert.deepEqual(hud[label+" Roster "+i],{
      Team:String(team),RosterID:i,CharID:[2,3,2,39,2,1,40,5,6][i],
      Superstar:Number(i===2),Captain:Number(i===0),"Fielding Hand":i===6?1:0,
      "Batting Hand":1,"Fielding Position":(i+3)%9,"Defensive Stats":{Stamina:10}
    });
  }
  const reordered = Object.fromEntries(Object.entries(hud).reverse());
  assert.equal(validateStartingHud(l,reordered),reordered);
  assert.throws(()=>validateStartingHud({...l,startGameId:"fed"},hud));
  assert.throws(()=>validateStartingHud(l,{...hud,"Runner 1B":{}}));
  assert.throws(()=>validateStartingHud(l,{...hud,StadiumID:"0"}));
});

test("P1 Home changes controller mapping while retaining side IDs",()=>{
  const l = lineup();
  l.away.port = 2;
  l.home.port = 0;
  l.stadium = "DK Jungle";
  const hud = startingHud(l);
  assert.equal(hud["First Batting Team"],1);
  assert.equal(hud["Home Port"],0);
  assert.equal(hud["Away Port"],2);
  assert.equal(hud["Home Roster 0"].Team,"1");
  assert.equal(hud["Away Roster 0"].Team,"0");
  assert.equal(hud.StadiumID,5);
  assert.equal(stockStadiums.length,6);
});

test("CPU rehearsals carry no mode",()=>{
  const l = lineup();
  l.tagSetId = -1;
  l.rehearsal = true;
  l.home.player = "CPU";
  for (const port of [4,5]) {
    l.home.port = port;
    assert.equal(startingHud(l).TagSetID,-1);
  }
});

for (const [name,change] of Object.entries({
  unconfirmed:l=>l.confirmed=false,
  id:l=>l.startGameId="0",
  mode:l=>l.tagSetId=-1,
  name:l=>l.away.player=l.home.player,
  p1:l=>l.away.port=3,
  cpu:l=>{l.home.player="CPU"; l.home.port=5;},
  stadium:l=>l.stadium="Toy Field",
  logo:l=>l.home.logo=48,
  mercy:l=>delete l.mercy,
  stars:l=>l.starSkills=1,
  bench:l=>l.away.players.push({}),
  repeated:l=>l.away.players[1].playerId=l.home.players[1].playerId,
  character:l=>l.home.players[1].sourceCharId=54,
  position:l=>l.home.players[1].fieldingPosition=3,
  hand:l=>l.home.players[0].battingHand=0,
  captain:l=>l.away.players[1].captain=true
})) test("rejects invalid "+name,()=>{
  const l = lineup();
  change(l);
  assert.throws(()=>startingHud(l));
});

test("Rio local lobby names use a UTF-8 byte limit",()=>{
  const l = lineup();
  l.away.player = "é".repeat(15);
  assert.equal(startingHud(l)["Away Player"],l.away.player);
  for (const name of ["Player 1","é".repeat(16),"+Host","A_B","A-B","A B","Bad\\name","Bad\"name"]) {
    l.away.player = name;
    assert.throws(()=>startingHud(l),/UTF-8/);
  }
});

test("allow planning forced Stars but block a Fast Reset export",()=>{
  const l = lineup();
  assert.equal(startingHud(l)["Away Roster 2"].Superstar,1);
  assert.throws(()=>ensureBootSupported(l),/Superstar/);
  l.away.players[2].superstar = false;
  assert.throws(()=>ensureBootSupported(l),/Superstar/);
  l.home.players[2].superstar = false;
  assert.equal(ensureBootSupported(l),l);
});

test("normal menus validate Stars without producing a Fast Reset file",()=>{
  const l={...lineup(),startMethod:"menu"};
  assert.throws(()=>validateLineup(l),/last copy/);
  for (const side of [l.away,l.home]) {
    side.players[0].captain=false;
    side.players[4].captain=true;
  }
  assert.equal(validateLineup(l),l);
  assert.throws(()=>startingHud(l),/menus/);
  assert.throws(()=>ensureBootSupported(l),/menus/);
  for (const startMethod of ["file","Menu",false,null,undefined]) {
    assert.throws(()=>validateLineup({...l,startMethod}),/start method/);
  }
  l.home.players[6].superstar=true;
  assert.throws(()=>validateLineup(l),/pitch/);
});
