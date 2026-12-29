import {fixture} from "./proof-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {standings,totals} from "../ui/league-book.mjs";
import {linkGame} from "../ui/season-live.mjs";
import {validateSnapshots} from "../ui/season-match.mjs";
import {creditStatement,makeProof,reconcileProofs} from "../ui/season-proof.mjs";
import {encodeRio,sha256} from "../ui/sha256.mjs";
import {recordStockGame} from "../ui/stock-results.mjs";

const proof=(f,side)=>makeProof(f.matchup,side,f.opening,f);
const both=f=>[proof(f,"away"),proof(f,"home")];
const record=(book,docs)=>reconcileProofs(book,book.games[0],docs);
const credit=(book,docs)=>creditStatement(book,book.games[0],docs);
const reload=book=>validateSnapshots(JSON.parse(JSON.stringify(book)));

// Cut the game to a number of halves and set the final score. The last play adds the final runs of a walk-off.
function finish(f,{halves,away,home,before=home,outs=3}) {
  const {Events}=f.report,at=f.report["Character Game Stats"];
  while (Events.length<halves*3) {
    const i=Events.length,half=Math.floor(i/3)%2;
    Events.push({...Events[i-6],"Event Num":i,Inning:1+Math.floor(i/6),"Half Inning":half});
  }
  Events.length=halves*3;
  for (const e of Events.slice(1)) Object.assign(e,{"Away Score":away,"Home Score":before});
  const last=Events.at(-1);
  last.RBI=home-before;
  Object.assign(f.report,{"Away Score":away,"Home Score":home,"Innings Played":last.Inning});
  Object.assign(f.hud,{...last,"Event Num":last["Event Num"]+"b",Outs:2,"Num Outs During Play":outs-2});
  delete f.hud.RBI;
  for (const [label,half] of [["Away",1],["Home",0]]) {
    const row=f.matchup.lineup[label.toLowerCase()].players.findIndex(p=>p.fieldingPosition===0);
    const plays=Events.filter(e=>e["Half Inning"]===half);
    Object.assign(at[label+" Roster "+row]["Defensive Stats"],
      {"Pitches Thrown":plays.filter(e=>e.Pitch).length,"Outs Pitched":plays.length});
  }
  return f;
}

test("the page writes the same digest as SHA-256 for every padding length",()=>{
  for (let n=0;n<260;n++) {
    const text="é".repeat(n%7)+"x".repeat(n);
    assert.equal(sha256(text),createHash("sha256").update(text).digest("hex"));
  }
  assert.equal(encodeRio({b:[],a:{d:1,c:"ü"}}),'{\n  "a": {\n    "c": "ü",\n    "d": 1\n  },\n  "b": []\n}\n');
});

test("a verified scheduled game counts once and keeps the Loaded from HUD mark beside its proof",()=>{
  const f=fixture(),docs=both(f),g=f.book.games[0];
  const next=reload(record(f.book,docs));
  const {result}=next.games[0];
  assert.equal(result.loadedFromHud,true);
  assert.equal(result.rehearsal,false);
  assert.deepEqual({...result.proof,creditId:0,evidenceSha256:0},{creditId:0,evidenceSha256:0,finish:"regulation",
    captures:docs.map(d=>d.capture),hudSha256:g.pack.hudSha256,packSha256:g.pack.packSha256});
  assert.equal(totals(next).length,18);
  assert.equal(standings(next).reduce((n,t)=>n+t.wins,0),1);
  const statement=credit(next,docs.toReversed());
  assert.deepEqual(statement,{format:"mssb-desk-credit-v1",creditId:result.proof.creditId,bookId:next.id,scheduledGameId:g.id,
    gameId:f.report.GameID,hudSha256:g.pack.hudSha256,packSha256:g.pack.packSha256,rehearsal:false,finish:"regulation",
    report:docs[0].report});
  assert.equal(statement.report["Loaded from HUD"],1);
  assert.deepEqual(credit(next,docs),statement);
});

test("accept each legal finish",()=>{
  for (const [name,change,expected] of [
    ["Home leads after the top of the ninth",{halves:17,away:2,home:5},"regulation"],
    ["walk-off with one out",{halves:18,away:2,home:4,before:2,outs:2},"regulation"],
    ["twelfth inning",{halves:24,away:3,home:2},null],
    ["mercy after a full inning",{halves:10,away:12,home:2,mercy:true},"mercy"],
    ["mercy walk-off in the bottom half",{halves:10,away:1,home:11,before:9,outs:2,mercy:true},"mercy"]
  ]) {
    const f=finish(fixture({mercy:Boolean(change.mercy)}),change);
    if (name==="twelfth inning") for (const e of f.report.Events.slice(1,-1)) e["Away Score"]=2;
    if (name==="twelfth inning") f.hud["Away Score"]=f.report.Events.at(-1)["Away Score"]=3;
    assert.equal(record(f.book,both(f)).games[0].result.proof.finish,expected ?? "regulation",name);
  }
});

test("refuse an early, tied, unfinished or continued game with its own reason",()=>{
  for (const [reason,options,change] of [
    [/mercy is off|final decoded HUD/,{},{halves:10,away:12,home:2}],
    [/ten-run lead/,{mercy:true},{halves:10,away:11,home:2}],
    [/ten-run lead/,{mercy:true},{halves:9,away:2,home:15}],
    [/stopped early/,{mercy:true},{halves:10,away:12,home:2,outs:2}],
    [/tied/,{},{halves:18,away:3,home:3}],
    [/still had to bat/,{},{halves:17,away:5,home:2}],
    [/not complete/,{},{halves:18,away:5,home:2,outs:2}],
    [/continues after/,{},{halves:18,away:2,home:5}],
    [/continues after/,{},{halves:20,away:5,home:2}],
    [/final score/,{mercy:true},{halves:10,away:1,home:12,before:11,outs:2}],
    [/number of innings/,{},{halves:26,away:5,home:2}]
  ]) {
    const f=finish(fixture(options),change);
    if (change.halves===26) for (const e of f.report.Events.slice(1,-1)) e["Away Score"]=2;
    assert.throws(()=>both(f),reason,JSON.stringify(change));
  }
});

test("refuse a resumed or edited start, on capture and on import",()=>{
  const changes=[o=>o.Outs=2,o=>o.Balls=1,o=>o.Strikes=1,o=>o["Star Chance"]=1,o=>o["Away Hits"]=3,o=>o["Home Stars"]=2,
    o=>o["Away Inning Scores"]=[5,0,0],o=>o["Home Inning Scores"]=[1],o=>o["Home Roster 3"]["Offensive Stats"].Doubles=1,
    o=>o["Away Roster 8"]["Defensive Stats"]["Batters Faced"]=4,o=>o["Away Roster 1"]["Defensive Stats"].Stamina=7,
    o=>o["Away Roster 1"]["Defensive Stats"]["Outs Per Position"]=[{C:3}],o=>delete o["Home Roster 0"]["Offensive Stats"],
    o=>delete o.Outs];
  for (const change of changes) {
    const f=fixture();
    change(f.opening);
    assert.throws(()=>both(f),/did not start fresh/,String(change));
    const clean=fixture(),docs=both(clean);
    docs.forEach(d=>change(d.opening));
    assert.throws(()=>record(clean.book,docs),/did not start fresh/,String(change));
  }
  for (const change of [o=>o.Inning=3,o=>o["Away Score"]=5,o=>o["Event Num"]="4a"]) {
    const f=fixture();
    change(f.opening);
    assert.throws(()=>both(f),/before the first play/);
  }
});

test("refuse one side, one captured opening twice, an older file and disagreement",()=>{
  const f=fixture(),docs=both(f),[a,h]=docs;
  for (const bad of [[],[a],[a,a],[a,h,h]]) assert.throws(()=>record(f.book,bad),/each human side/);
  const same=["away","home"].map(s=>makeProof(f.matchup,s,f.opening,f,a.capture));
  assert.throws(()=>record(f.book,same),/same captured opening/);
  const edit=change=>{const copy=structuredClone(docs);change(copy);return ()=>record(f.book,copy);};
  assert.throws(edit(d=>{d[0].format="mssb-private-result-v1";}),/older Front Office/);
  assert.throws(edit(d=>{delete d[0].capture;}),/capture ID/);
  assert.throws(edit(d=>{d[1].report["Character Game Stats"]["Away Roster 2"]["Offensive Stats"].Hits=1;}),/disagree/);
  assert.throws(edit(d=>{d[1].report.Events[9]["Batter Roster Loc"]=1;}),/disagree/);
  assert.throws(edit(d=>{d.forEach(x=>{x.report["Quitter Team"]="Home";});}),/quitter/);
  assert.throws(edit(d=>{d.forEach(x=>{x.approved=true;});}),/unexpected fields/);
  assert.equal(f.book.games[0].result,undefined);
});

test("refuse a different starting file, even with the same digest in the season and both results",()=>{
  const f=fixture(),docs=both(f);
  const other=structuredClone(docs);
  other.forEach(d=>{d.hudSha256="c".repeat(64);});
  assert.throws(()=>record(f.book,other),/unexpected fields/);
  const book=structuredClone(f.book);
  book.games[0].pack.hudSha256="c".repeat(64);
  assert.throws(()=>record(book,other),/starting file differs/);
  const matchup={...f.matchup,hudSha256:"c".repeat(64)};
  assert.throws(()=>makeProof(matchup,"away",f.opening,f),/starting file differs/);
  const swapped=structuredClone(docs);
  swapped.forEach(d=>{d.gameId=f.book.games[1].id;});
  assert.throws(()=>record(f.book,swapped),/matchup IDs/);
});

test("refuse a repeat after a restart, an aborted ID and a second scheduled game with the same Rio game",()=>{
  const f=fixture(),docs=both(f),next=reload(record(f.book,docs));
  assert.throws(()=>record(next,docs),/already has a result/);
  const first=next.games[0].result.proof;
  const copy=structuredClone(next);
  copy.games[1]={...structuredClone(copy.games[0]),id:copy.games[1].id};
  assert.throws(()=>validateSnapshots(copy));
  const linked=linkGame(f.book,f.book.games[0],f.opening);
  const discarded={...f.book,discardedGameIds:[linked.games[0].liveId]};
  assert.throws(()=>record(discarded,docs),/aborted/);
  // An older backup can record the same evidence again. The saved digest shows that it is the same game.
  const again=record(reload(f.book),docs).games[0].result.proof;
  assert.equal(again.evidenceSha256,first.evidenceSha256);
  assert.notEqual(again.creditId,first.creditId);
});

test("practice, CPU, menu, unplayed and older results never produce a credit statement",()=>{
  for (const options of [{cpu:true},{rehearsal:true}]) {
    const f=fixture(options),docs=options.cpu ? [proof(f,"away")] : both(f);
    assert.equal(docs[0].format,"mssb-private-result-v1");
    const next=record(f.book,docs);
    assert.equal(next.games[0].result.proof,undefined);
    assert.throws(()=>credit(next,docs),/Practice/);
    const forged=structuredClone(next);
    forged.games[0].result.proof=reloadProof();
    assert.throws(()=>validateSnapshots(forged),/saved proof/);
  }
  const menu=fixture({menu:true}),files=both(menu);
  assert.throws(()=>credit(record(menu.book,files),files),/menus/);
  const f=fixture(),docs=both(f);
  assert.throws(()=>credit(f.book,docs),/first/);
  const older=structuredClone(record(f.book,docs));
  delete older.games[0].result.proof;
  assert.doesNotThrow(()=>validateSnapshots(older));
  assert.throws(()=>credit(older,docs),/without the full opening/);
  assert.throws(()=>recordStockGame(f.book,f.book.games[0].id,f),/both streamers/);
});

function reloadProof() {
  const f=fixture();
  return record(f.book,both(f)).games[0].result.proof;
}

test("a changed saved proof stops the season, and only the recorded pair makes a statement",()=>{
  const f=fixture(),docs=both(f),next=record(f.book,docs);
  for (const change of [p=>p.creditId="x",p=>p.finish="quit",p=>p.captures=[p.captures[0],p.captures[0]],p=>p.captures.pop(),
    p=>p.hudSha256="c".repeat(64),p=>p.packSha256="c".repeat(64),p=>p.evidenceSha256="",p=>p.approved=true]) {
    const bad=structuredClone(next);
    change(bad.games[0].result.proof);
    assert.throws(()=>validateSnapshots(bad),/saved proof/,String(change));
  }
  const unmarked=structuredClone(next);
  delete unmarked.games[0].result.loadedFromHud;
  assert.throws(()=>validateSnapshots(unmarked),/saved proof/);
  assert.throws(()=>credit(next,both(f)),/not the two results/);
  const edited=structuredClone(docs);
  edited.forEach(d=>{d.report["Character Game Stats"]["Away Roster 1"]["Offensive Stats"].RBI=9;});
  assert.throws(()=>credit(next,edited),/not the two results/);
});
