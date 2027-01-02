import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fixture} from "./proof-fixture.mjs";
import {defaultRio,rioVersions} from "../ui/rio-versions.mjs";
import {ensureBootSupported,startingHud,validateLineup} from "../ui/stock-hud.mjs";
import {checkMatchup,currentLineup,makeLineup,saveSnapshot,validateSnapshots} from "../ui/season-match.mjs";
import {checkLiveStart} from "../ui/season-live.mjs";
import {makeProof,reconcileProofs} from "../ui/season-proof.mjs";
import {recordEvidence} from "../ui/stock-results.mjs";
import {validateBook} from "../ui/league-book.mjs";

const versions=Object.keys(rioVersions);
const reload=book=>validateSnapshots(validateBook(JSON.parse(JSON.stringify(book))));
const proof=(f,side)=>makeProof(f.matchup,side,f.opening,f);
const both=f=>[proof(f,"away"),proof(f,"home")];
const record=(f,docs=both(f))=>reconcileProofs(f.book,f.book.games[0],docs);

/** The fields that Rio added after 2.3.0, as its source writes them for two people with a game mode. */
function newerFields(f,version) {
  if (version!=="2.3.0") Object.assign(f.report,{"Gecko Code Versions":[12,40],"Code Hash":"0a".repeat(32),"Game Hash":"0b".repeat(32)});
  if (version==="2.3.2") for (const doc of [f.opening,f.hud,f.report]) Object.assign(doc,{"Away CPU Level":null,"Home CPU Level":null});
  return f;
}

test("both lists name the same versions, and a new lineup gets 2.3.2",()=>{
  const rust=readFileSync(new URL("../src/rio_version.rs",import.meta.url),"utf8");
  const list=rust.match(/VERSIONS: &\[\(&str, bool\)\] = &\[([^\]]+)\]/)[1];
  assert.deepEqual(Object.fromEntries([...list.matchAll(/\("([\d.]+)", (true|false)\)/g)].map(m=>[m[1],{fastResetStars:m[2]==="true"}])),
    Object.fromEntries(versions.map(v=>[v,{fastResetStars:rioVersions[v].fastResetStars}])));
  assert.equal(defaultRio,"2.3.2");
  assert.equal(fixture().matchup.lineup.version,"2.3.2");
});

for (const version of versions) test("a game on Rio "+version+" is linked, recorded and opened again",()=>{
  const f=newerFields(fixture({version}),version);
  assert.equal(startingHud(f.matchup.lineup).Version,version);
  assert.equal(checkMatchup(f.matchup),f.matchup);
  const next=record(f);
  assert.equal(next.games[0].result.lines.length,18);
  assert.deepEqual(reload(next),next);
});

test("a season with a saved 2.3.0 lineup keeps that version until the organizer changes it",()=>{
  const f=fixture({version:"2.3.0"}),book=reload(f.book),game=book.games[0];
  const old=currentLineup(book,game);
  assert.equal(old.version,"2.3.0");
  const {version,...settings}=old;
  const {lineup}=makeLineup(book,game,settings);
  assert.equal(lineup.version,"2.3.2");
  assert.equal(reload(saveSnapshot(book,game,lineup)).games[0].lineup.version,"2.3.2");
});

test("one game never mixes versions, and the message names both",()=>{
  for (const [version,other] of [["2.3.2","2.3.0"],["2.3.0","2.3.2"],["2.3.2","2.3.1"]]) {
    const mixed=file=>new RegExp(("This matchup is for Rio "+version+", but the "+file+" is from Rio "+other+". Both players need Rio "+version+".").replaceAll(".","\\."));
    for (const [key,file] of [["opening","opening HUD"],["hud","final HUD"],["report","final report"]]) {
      const f=fixture({version});
      f[key].Version=other;
      assert.throws(()=>proof(f,"away"),mixed(file+" from the away side"));
    }
    const live=fixture({version});
    live.opening.Version=other;
    assert.throws(()=>checkLiveStart(live.matchup.lineup,live.opening),mixed("opening HUD"));
    for (const [key,file] of [["hud","final HUD"],["report","final report"]]) {
      const f=fixture({version,cpu:true});
      f[key].Version=other;
      assert.throws(()=>recordEvidence(f.book,f.book.games[0].id,f),mixed(file));
    }
    // One player updated Rio, the other did not.
    const f=fixture({version}),docs=both(f);
    for (const key of ["opening","hud","report"]) docs[1][key].Version=other;
    assert.throws(()=>record(f,docs),mixed("opening HUD from the home side"));
    assert.throws(()=>record(f,docs.toReversed()),mixed("opening HUD from the home side"));
  }
});

test("an unknown version is refused by name",()=>{
  const supported=/supports Rio 2\.3\.2, 2\.3\.1, 2\.3\.0\./;
  for (const [version,name] of [["2.3.3",/for Rio 2\.3\.3\./],["2.2.0",/for Rio 2\.2\.0\./],["toString",/Rio toString/],
    [undefined,/an unknown Rio version/],[2.3,/an unknown Rio version/],["<b>",/an unknown Rio version/]]) {
    const f=fixture(),lineup={...f.matchup.lineup,version};
    for (const use of [()=>validateLineup(lineup),()=>ensureBootSupported(lineup),()=>checkMatchup({...f.matchup,lineup})]) {
      assert.throws(use,supported);
      assert.throws(use,name);
    }
    f.opening.Version=version;
    assert.throws(()=>checkLiveStart(f.matchup.lineup,f.opening),version==="2.3.3" ? /is from Rio 2\.3\.3\./ : /opening HUD is from/);
    f.book.games[0].lineup=lineup;
    assert.throws(()=>validateSnapshots(f.book),supported);
  }
});

test("only Rio 2.3.2 starts a lineup with Superstars by Fast Reset",()=>{
  for (const version of versions) {
    const f=fixture({version}),{lineup}=f.matchup;
    const slot=lineup.away.players.findIndex(p=>p.fieldingPosition!==0 && !p.captain);
    assert.equal(ensureBootSupported(lineup),lineup);
    lineup.away.players[slot].superstar=true;
    assert.equal(startingHud(lineup)["Away Roster "+slot].Superstar,1);
    if (version!=="2.3.2") {
      assert.throws(()=>ensureBootSupported(lineup),/Superstars needs Rio 2\.3\.2/);
      continue;
    }
    assert.equal(ensureBootSupported(lineup),lineup);
    // Rio reads the flag from the running game. A Star that got lost must stop the link.
    assert.throws(()=>checkLiveStart(lineup,f.opening),new RegExp("Live lineup differs at Away Roster "+slot));
    f.opening["Away Roster "+slot].Superstar=1;
    assert.equal(checkLiveStart(lineup,f.opening),f.opening.GameID);
  }
});
