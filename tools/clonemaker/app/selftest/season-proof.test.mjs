import {fixture} from "./proof-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {proposeTrade,executeTrade,totals} from "../ui/league-book.mjs";
import {discardAttempt,linkGame} from "../ui/season-live.mjs";
import {cleanOpening,makeProof,reconcileProofs} from "../ui/season-proof.mjs";

const proof=(f,side="away")=>makeProof(f.matchup,side,f.opening,f);
const both=f=>[proof(f),proof(f,"home")];
const record=(book,docs)=>reconcileProofs(book,book.games[0],docs);

test("project only validated game fields and preserve pickoffs and pitcher counts",()=>{
  const f=fixture();
  const privateValue="never-export";
  for (const obj of [f.opening,f.opening["Home Roster 0"],f.hud,f.report,f.report.Events[0],
    f.report.Events[0].Pitch,f.report["Character Game Stats"]["Away Roster 0"]["Offensive Stats"]])
    obj.private={account:privateValue};
  const clean=cleanOpening(f.matchup.lineup,f.opening);
  const a=proof(f);
  assert.deepEqual(a.opening,clean);
  assert.equal(JSON.stringify(a).includes(privateValue),false);
  assert.deepEqual(a.report.Events[0].Pitch,{});
  assert.equal(Object.hasOwn(a.report.Events[1],"Pitch"),false);
  assert.equal(a.report.Events[0]["Away Score"],0);
  f.report.Events[0].Pitch.private="different";
  delete f.report.Events[0].RBI;
  const b=proof(f,"home");
  b.report=Object.fromEntries(Object.entries(b.report).reverse());
  const before=structuredClone([f.book,a,b]);
  const next=record(f.book,[b,a]);
  assert.deepEqual([f.book,a,b],before);
  assert.equal(next.games[0].liveId,f.opening.GameID);
  assert.equal(next.games[0].result.lines.length,18);
  assert.equal(next.games[0].pitching[next.games[0].home][0].pitches,26);
  assert.throws(()=>record(next,[a,b]),/unplayed/);
});

test("one offline human may submit a CPU rehearsal but two humans need both sides",()=>{
  const f=fixture({cpu:true});
  const a=proof(f);
  assert.throws(()=>proof(f,"home"),/human/);
  assert.throws(()=>record(f.book,[a,a]),/human/);
  const next=record(f.book,[a]);
  assert.equal(next.games[0].result.rehearsal,true);
  assert.deepEqual(totals(next),[]);
  f.report.Netplay=1;
  assert.throws(()=>proof(f));
  for (const rehearsal of [true,false]) {
    const two=fixture({rehearsal,menu:true}),[away,home]=both(two);
    assert.ok(away.lineupSha256 && !away.hudSha256);
    for (const docs of [[],[away],[away,away],[away,home,home]]) assert.throws(()=>record(two.book,docs));
    assert.equal(record(two.book,[away,home]).games[0].result.rehearsal,rehearsal);
  }
});

test("reject wrong opening, quit, mismatched IDs, raw nested values and inconsistent or excessive data before export",()=>{
  for (const change of [f=>f.opening["Event Num"]="0b",f=>f.opening.GameID="1",
    f=>f.opening["Away Player"]={id:"bad"},f=>f.hud["Away Roster 2"]["Fielding Position"]={},
    f=>f.report.Netplay=0,f=>f.report["Quitter Team"]="Home",f=>f.report.Events[1].Pitch=[],
    f=>f.report.Events[2].Pitch=null,f=>f.report.Events.at(-1).RBI={id:1},
    f=>f.report.Events.length=1000000,f=>f.report.Events.pop(),f=>f.report["Character Game Stats"].extra={},
    f=>f.report["Character Game Stats"]["Away Roster 0"]["Offensive Stats"].Hits=5,
    f=>f.report["Character Game Stats"]["Home Roster 0"]["Defensive Stats"].Strikeouts=[0]]) {
    const f=fixture();
    change(f);
    assert.throws(()=>proof(f),String(change));
  }
});

test("proof import fails closed on extra fields, wrong matchup, altered game data or invalid agreement",()=>{
  const f=fixture(),docs=both(f);
  for (const change of [d=>d.format="old",d=>d.bookId="old",d=>d.gameId="old",d=>d.packSha256="c".repeat(64),
    d=>d.hudSha256="c".repeat(64),d=>d.lineupSha256=d.hudSha256,d=>d.raw={},d=>d.opening.user="x",
    d=>d.hud["Away Roster 1"].extra=1,d=>d.report.Events[0].Pitch.secret="x",
    d=>d.report["Character Game Stats"]["Home Roster 1"]["Offensive Stats"].extra=0,
    d=>d.opening.GameID="1",d=>d.report.Events[2]["Batter Roster Loc"]=5,
    d=>d.report["Character Game Stats"]["Away Roster 1"]["Offensive Stats"].Hits=2]) {
    const bad=structuredClone(docs);
    change(bad[0]);
    assert.throws(()=>record(f.book,bad),String(change));
  }
  for (const d of docs) d.report["Quitter Team"]="Away";
  assert.throws(()=>record(f.book,docs),/quitter/);
  assert.equal(f.book.games[0].liveId,undefined);
});

test("unlinked transfers must be current, linked evidence uses frozen owners after trades",()=>{
  const f=fixture(),docs=both(f),g=f.book.games[0];
  const linked=linkGame(f.book,g,f.opening);
  const wrong=linkGame(f.book,g,{...f.opening,GameID:"dead"});
  assert.throws(()=>record(wrong,docs),/different/);
  const trade=b=>{
    const moves=["away","home"].map((side,i)=>({from:g[side],to:i?g.away:g.home,playerId:g.lineup[side].players[2].playerId}));
    const proposed=proposeTrade(b,moves);
    return executeTrade(proposed,proposed.proposals[0].id);
  };
  assert.throws(()=>record(trade(f.book),docs),/changed|confirm/);
  const next=record(trade(linked),docs);
  assert.equal(next.games[0].result.lines[2].id,g.lineup.away.players[2].playerId);
  assert.equal(next.games[0].result.lines[2].teamId,g.away);
});

test("keep the final play for a walk-off and fail if both documents omit required evidence",()=>{
  const f=fixture();
  f.hud["Home Score"]=f.report.Events.at(-1)["Home Score"]=3;
  f.report["Home Score"]=4;
  f.report.Events.at(-1).RBI=1;
  const docs=both(f);
  assert.equal(record(f.book,docs).games[0].result.home,4);
  for (const d of docs) delete d.report.Events.at(-1).RBI;
  assert.throws(()=>record(f.book,docs),/score/);
});

test("two offline human participants still require a pair and the declared sides are independent of order",()=>{
  const f=fixture({rehearsal:true});
  f.report.Netplay=0;
  const [away,home]=both(f);
  assert.throws(()=>record(f.book,[home]),/human/);
  assert.equal(record(f.book,[home,away]).games[0].result.rehearsal,true);
  const late=structuredClone(f);
  late.opening["Event Num"]="0b";
  assert.throws(()=>cleanOpening(late.matchup.lineup,late.opening),/first play/);
});

test("compare intermediate scores, even when final scores match",()=>{
  const f=fixture(),docs=both(f);
  docs[0].report.Events[44]["Away Score"]++;
  assert.throws(()=>record(f.book,docs),/disagree/);
});

test("old IDs stay discarded through backup, abort and practice reset",()=>{
  const f=fixture({cpu:true}),g=f.book.games[0];
  const docs=[proof(f)];
  const linked=linkGame(f.book,g,f.opening);
  const finished=record(f.book,docs);
  for (const attempt of [linked,finished]) {
    const cleared=JSON.parse(JSON.stringify(discardAttempt(attempt,attempt.games[0])));
    assert.deepEqual(cleared.discardedGameIds,[f.opening.GameID]);
    const restart={...cleared,games:f.book.games};
    assert.throws(()=>linkGame(restart,restart.games[0],f.opening),/aborted/);
    assert.throws(()=>record(restart,docs),/aborted/);
    assert.doesNotThrow(()=>linkGame(restart,restart.games[0],{...f.opening,GameID:"af124"}));
  }
  const real=fixture(),scored=record(real.book,both(real));
  assert.throws(()=>discardAttempt(scored,scored.games[0]));
});
