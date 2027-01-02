import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./proof-fixture.mjs";
import {readRioRoster} from "../ui/season-rio.mjs";
import {copyWarnings,gameRoster,quickProblems,quickSteps} from "../ui/season-quick.mjs";

const text=lineup=>quickSteps(lineup).map(([title,items])=>[title,...items].join("\n")).join("\n");

test("the roster of a game is the confirmed lineup, with its logo",()=>{
  const f=fixture({rosters:true}),{lineup}=f.matchup;
  for (const side of ["away","home"]) {
    const r=gameRoster(lineup,side);
    assert.equal(r.Logo,lineup[side].logo);
    assert.match(r.ID,/^[0-9a-f]{32}$/);
    assert.deepEqual(r.Players.map(p=>p["Player ID"]),lineup[side].players.map(p=>p.playerId));
    assert.equal(r.Players.filter(p=>p.Captain).length,1);
    assert.deepEqual(readRioRoster(f.book,r).changes,[]);
  }
  const dk=gameRoster(lineup,"home").Players[4];
  assert.deepEqual([dk.CharID,dk["Batting Hand"],dk["Fielding Hand"],dk["Player Name"],dk["Jersey Number"]],[2,0,1,"Jetty","63"]);
});

test("the steps name the accounts, ports and settings of this game in Rio's words",()=>{
  const steps=text(fixture({rosters:true,mercy:true}).matchup.lineup);
  for (const part of ["Open Rosters Folder","ID 71","“Quick Match Allowed”","Assign Controller Ports","Summit gets port 1. Harbor gets port 2.",
    "Quick Match Set-up","Home team: Harbor · Stadium: DK's Jungle · Innings: 9 · Star skills: on · Mercy: on","Summit plays Summit Pines"])
    assert.ok(steps.includes(part),part);
  // The watcher has to run before the host starts the game.
  assert.ok(steps.indexOf("Watch first pitch")<steps.indexOf("the host selects Start"));
  const practice=text(fixture({rosters:true,cpu:true}).matchup.lineup);
  assert.ok(practice.includes("Home team: Player 2") && practice.includes("Put both files"));
  // The names of the boxes in Rio Config, in the order in which the player needs them.
  const order=["Rio Config","Rio Accounts, choose Summit as Player 1","Game Mode, choose No Game Mode Selected","Local Quick Match, turn on Quick Match Set-up",
    "Players: Player 1 vs. CPU","“The match is ready.”","turn Quick Match Set-up off"].map(part=>practice.indexOf(part));
  assert.ok(order.every((at,i)=>at>0 && (!i || at>order[i-1])),order.join());
  // Rio shows that button only to developers.
  assert.ok(!practice.includes("Test Game"));
  assert.ok(!practice.includes("Quick Match Allowed") && !practice.includes("Assign"));
  assert.ok(text(fixture({rosters:true,rehearsal:true}).matchup.lineup).includes("Choose no Game Mode."));
});

test("the help quotes what Rio says about game modes and captains",()=>{
  const find=said=>quickProblems.find(([says])=>says.includes(said))[1];
  assert.match(find("This Game Mode doesn't allow Quick Match."),/Tell the organizer: .*“Quick Match Allowed”/);
  assert.match(find("This Game Mode needs a captain, and …'s roster doesn't have one."),/no captain/);
});

test("a pair that Rio cannot tell apart is named, other lineups get no warning",()=>{
  assert.deepEqual(copyWarnings(fixture({rosters:true}).matchup.lineup),[]);
  assert.deepEqual(copyWarnings(fixture({rosters:true,sameHands:true}).matchup.lineup),
    ["Harbor Lights: #19 Beacon and #63 Jetty are both DK with the same hands."]);
});
