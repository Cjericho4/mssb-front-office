import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./proof-fixture.mjs";
import {checkPack,checkPlayerIds,recordEvidence,sameCopies} from "../ui/stock-results.mjs";
import {validateLineup} from "../ui/stock-hud.mjs";
import {validateBook} from "../ui/league-book.mjs";
import {checkMatchup} from "../ui/season-match.mjs";
import {checkLiveStart} from "../ui/season-live.mjs";
import {cleanOpening,creditStatement,makeProof,reconcileProofs} from "../ui/season-proof.mjs";

// A private build of Rio writes "Player ID" into every row of a game that was started from two rosters.
function withIds(f,change=()=>{}) {
  const lineup=f.book.games[0].lineup;
  const add=rows=>{
    for (const label of ["Away","Home"]) lineup[label.toLowerCase()].players.forEach((p,i)=>{
      rows[label+" Roster "+i]["Player ID"]=p.playerId;
    });
    change(rows,lineup);
  };
  for (const rows of [f.opening,f.hud,f.report["Character Game Stats"]]) add(rows);
  return f;
}
const twins=l=>l.home.players.map((p,i)=>[p.sourceCharId,i]).filter(([s])=>s===2).map(([,i])=>"Home Roster "+i);
const swap=(rows,l)=>{
  const [a,b]=twins(l);
  [rows[a]["Player ID"],rows[b]["Player ID"]]=[rows[b]["Player ID"],rows[a]["Player ID"]];
};
const start=f=>checkLiveStart(f.book.games[0].lineup,f.opening);
const finish=f=>{
  const game=f.book.games[0];
  const book={...f.book,games:f.book.games.map(g=>g===game ? {...g,liveId:f.report.GameID} : g)};
  return recordEvidence(book,game.id,f);
};

test("games of released Rio versions have no player IDs and still count",()=>{
  const f=fixture({menu:true,cpu:true});
  assert.equal(checkPlayerIds(f.book.games[0].lineup,f.hud),false);
  assert.equal(start(f),f.opening.GameID);
  assert.equal(finish(f).games[0].result.lines.length,18);
});

test("a new game from rosters with the right IDs is accepted at the start and at the end",()=>{
  const f=withIds(fixture({menu:true,cpu:true}));
  assert.equal(checkPlayerIds(f.book.games[0].lineup,f.hud),true);
  assert.equal(start(f),f.opening.GameID);
  assert.equal(finish(f).games[0].result.lines.length,18);
  const loud=withIds(fixture({menu:true,cpu:true}),rows=>{
    for (const r of Object.values(rows)) if (r?.["Player ID"]) r["Player ID"]=r["Player ID"].toUpperCase();
  });
  assert.equal(start(loud),loud.opening.GameID);
});

test("two copies of a character that changed places are noticed, although all else is equal",()=>{
  const f=withIds(fixture({menu:true,cpu:true}),swap);
  assert.throws(()=>start(f),/batter 2: the lineup has #19 Beacon, but the opening HUD has #63 Jetty\. Compare the original Rio files/);
  assert.throws(()=>finish(f),/the lineup has #19 Beacon, but/);
});

test("a missing, foreign or one-sided ID stops the import",()=>{
  const gone=withIds(fixture({menu:true,cpu:true}),rows=>{delete rows["Away Roster 4"]["Player ID"];});
  assert.throws(()=>start(gone),/batter 5: the opening HUD has no player ID for/);
  const foreign=withIds(fixture({menu:true,cpu:true}),rows=>{rows["Away Roster 4"]["Player ID"]="00000000-0000-4000-8000-000000000001";});
  assert.throws(()=>start(foreign),/not in this lineup/);
  const half=withIds(fixture({menu:true,cpu:true}));
  for (const r of Object.values(half.report["Character Game Stats"])) delete r["Player ID"];
  assert.throws(()=>finish(half),/Only one of the two files/);
});

// The way of a real result: each streamer saves a file, and the organizer opens both.
const games=[["a new game from rosters",{rosters:true}],["a new game from the menus",{menu:true}],["Fast Reset",{}]];
const sources=f=>[f.opening,f.hud,f.report["Character Game Stats"]];
const result=(f,side)=>makeProof(f.matchup,side,f.opening,f);
const admit=f=>reconcileProofs(f.book,f.book.games[0],[result(f,"away"),result(f,"home")]);
const everyId=rows=>Object.values(rows).map(r=>r?.["Player ID"]).filter(Boolean);

for (const [name,options] of games) {
  test("both result files keep all IDs in lower case: "+name,()=>{
    const f=withIds(fixture(options),rows=>{
      for (const r of Object.values(rows)) if (r?.["Player ID"]) r["Player ID"]=r["Player ID"].toUpperCase();
    });
    const expected=["away","home"].flatMap(side=>f.matchup.lineup[side].players.map(p=>p.playerId));
    assert.deepEqual(everyId(cleanOpening(f.matchup.lineup,f.opening)),expected);
    for (const side of ["away","home"]) for (const rows of sources(result(f,side))) assert.deepEqual(everyId(rows),expected);
    assert.equal(admit(f).games[0].result.lines.length,18);
  });

  test("two exchanged copies stop at the first file, whoever has them: "+name,()=>{
    const good=withIds(fixture(options));
    const bad=structuredClone(good);
    for (const rows of sources(bad)) swap(rows,bad.matchup.lineup);
    assert.throws(()=>cleanOpening(bad.matchup.lineup,bad.opening),/the lineup has #19 Beacon, but/);
    assert.throws(()=>result(bad,"home"),/the lineup has #19 Beacon, but/);
    // A file that was made or changed by something else must not pass at the organizer either.
    const docs=[result(good,"away"),result(good,"home")];
    for (const rows of sources(docs[1])) swap(rows,good.matchup.lineup);
    assert.throws(()=>reconcileProofs(good.book,good.book.games[0],docs),/the lineup has #19 Beacon, but/);
  });

  test("the opening, the last HUD, the report and both streamers need the same coverage: "+name,()=>{
    for (const part of [0,1,2]) {
      const f=withIds(fixture(options));
      for (const r of Object.values(sources(f)[part])) if (r && typeof r==="object") delete r["Player ID"];
      assert.throws(()=>result(f,"away"),/Only some of the opening/);
      const one=withIds(fixture(options));
      delete sources(one)[part]["Home Roster 3"]["Player ID"];
      assert.throws(()=>result(one,"home"),/batter 4: the .* has no player ID for/);
      for (const wrong of [null,7,"","DK",{}]) {
        const broken=withIds(fixture(options));
        sources(broken)[part]["Home Roster 3"]["Player ID"]=wrong;
        assert.throws(()=>result(broken,"home"),/Check the decoded Player ID/);
      }
    }
    const f=fixture(options),withId=withIds(structuredClone(f));
    assert.throws(()=>reconcileProofs(f.book,f.book.games[0],[result(withId,"away"),result(f,"home")]),/disagree/);
    const plain=[result(f,"away"),result(f,"home")];
    assert.equal(JSON.stringify(plain).includes("Player ID"),false);
    assert.equal(admit(f).games[0].result.lines.length,18);
  });
}

test("a game from rosters has one fingerprint, its lineup, and no pack",()=>{
  const f=withIds(fixture({rosters:true})),{lineup}=f.matchup;
  assert.deepEqual(Object.keys(f.matchup),["format","lineup","lineupSha256"]);
  assert.equal(checkMatchup(JSON.parse(JSON.stringify(f.matchup))).lineup.startMethod,"rosters");
  const docs=[result(f,"away"),result(f,"home")].map(d=>JSON.parse(JSON.stringify(d)));
  for (const d of docs) assert.equal(Object.hasOwn(d,"packSha256"),false);
  const done=reconcileProofs(f.book,f.book.games[0],docs).games[0];
  assert.equal(done.liveId,f.opening.GameID);
  assert.equal(done.result.rehearsal,false);
  assert.throws(()=>checkMatchup({...f.matchup,packSha256:"a".repeat(64)}),/Matchup\.json/);
  assert.throws(()=>checkPack(lineup,{...f.matchup,packSha256:"a".repeat(64)}),/fingerprint/);
  const other=structuredClone(f.matchup);
  other.lineup.mercy=!other.lineup.mercy;
  assert.throws(()=>checkMatchup(other),/fingerprint/);
  // Rio marks a resumed game. That is not the new game that was confirmed.
  assert.throws(()=>cleanOpening(lineup,{...f.opening,"Loaded from HUD":1}),/live decoded HUD/);
  assert.throws(()=>validateLineup({...lineup,startMethod:"other"}),/start method/);
});

test("a matchup for the private test build still needs all IDs, and the released Rio does not fit it",()=>{
  const f=fixture({rosters:true,version:"2.3.0"}),{lineup}=f.matchup;
  assert.equal(f.opening.Version,"2.3.0");
  assert.throws(()=>result(f,"away"),/no player IDs\. This matchup is for the private test build/);
  assert.equal(admit(withIds(structuredClone(f))).games[0].result.matchedBy,"playerId");
  assert.throws(()=>checkLiveStart(lineup,{...f.opening,Version:"2.3.2"}),/for Rio 2\.3\.0, but the opening HUD is from Rio 2\.3\.2/);
});

test("Quick Match without IDs goes by the batting order, and the result says so",()=>{
  const f=fixture({rosters:true}),done=admit(f).games[0];
  assert.equal(f.matchup.lineup.version,"2.3.2");
  assert.equal(done.result.matchedBy,"battingOrder");
  assert.equal(done.result.rehearsal,false);
  assert.deepEqual(done.result.lines.map(p=>p.id),["away","home"].flatMap(s=>f.matchup.lineup[s].players.map(p=>p.playerId)));
  assert.equal(admit(withIds(fixture({rosters:true}))).games[0].result.matchedBy,"playerId");
  const book=admit(f);
  book.games[0].result.matchedBy="somehow";
  assert.throws(()=>validateBook(book),/how this result was matched/);
});

test("without IDs a wrong character, hand, star, captain, logo, account or setting still stops the game",()=>{
  const refuse=(change,message)=>{
    const f=fixture({rosters:true});
    change(f.opening);
    assert.throws(()=>result(f,"home"),message);
  };
  const row=(key,value)=>h=>{h["Home Roster 3"][key]=value;};
  refuse(row("CharID","Boo"),/Harbor Lights, batter 4 .*character is Boo in Rio and /);
  refuse(row("Batting Hand","Left"),/batter 4 .*batting hand is Left in Rio and Right in/);
  refuse(row("Superstar",1),/batter 4 .*Superstar is yes in Rio and no in/);
  refuse(row("Captain",1),/batter 4 .*captain is yes in Rio and no in/);
  refuse(h=>{h["Home Logo"]="Mario Heroes";},/Harbor Lights has the logo Mario Heroes in Rio.*Save the roster from this matchup again/);
  refuse(h=>{h["Home Player"]="Somebody";},/Home team is Somebody in Rio/);
  refuse(h=>{h["Away Port"]=2;},/Away name, controller/);
  refuse(h=>{h.StadiumID="Yoshi Park";},/Stadium is Yoshi Park in Rio\. The confirmed matchup has DK Jungle/);
  refuse(h=>{h["Innings Selected"]=7;},/Innings is 7 in Rio/);
  refuse(h=>{h["Mercy On"]=1;},/Mercy is on in Rio\. The confirmed matchup has off/);
  refuse(h=>{h["Star Skills On"]=0;},/Star skills is off/);
  refuse(h=>{h.TagSetID=-1;},/Game Mode ID is -1/);
  // The same values are checked again at the end.
  const late=fixture({rosters:true});
  for (const rows of [late.hud,late.report["Character Game Stats"]]) rows["Home Roster 3"]["Fielding Hand"]="Left";
  assert.throws(()=>result(late,"home"),/confirmed player at Home Roster 3/);
});

test("copies with the same hands are listed, other copies are not",()=>{
  const list=options=>sameCopies(fixture({rosters:true,...options}).matchup.lineup).map(c=>[c.side,c.players.map(p=>p.number)]);
  // Summit has three DKs: one throws left, one is captain. Harbor has two, and one throws left.
  assert.deepEqual(list({}),[]);
  assert.deepEqual(list({sameHands:true}),[["home",["19","63"]]]);
});

test("copies that changed only their batting spots show up by their positions",()=>{
  const f=fixture({rosters:true,sameHands:true}),[a,b]=twins(f.matchup.lineup);
  const field="Fielding Position",{opening}=f;
  [opening[a][field],opening[b][field]]=[opening[b][field],opening[a][field]];
  assert.throws(()=>result(f,"away"),/batter 2 \(#19 Beacon\): position is .*#63 Jetty, also DK\. The two may have changed places/);
  // With both exchanged, Rio's files are the same as for the confirmed lineup. This is the gap that the app tells people about.
  assert.equal(admit(fixture({rosters:true,sameHands:true})).games[0].result.matchedBy,"battingOrder");
});

test("Quick Match needs a release that has it, or the private test build",()=>{
  const {matchup:{lineup}}=fixture({rosters:true});
  assert.equal(lineup.version,"2.3.2");
  for (const version of ["2.3.2","2.3.0"]) assert.ok(validateLineup({...lineup,version}));
  assert.throws(()=>validateLineup({...lineup,version:"2.3.1"}),/Quick Match needs Rio 2\.3\.2\. This lineup is for Rio 2\.3\.1\./);
  assert.throws(()=>validateLineup({...lineup,version:"2.3.3"}),/supports Rio/);
});

test("rosters can have any copy as the captain, the menus only the last one",()=>{
  const lineup=structuredClone(fixture({rosters:true}).matchup.lineup),{players}=lineup.home;
  const [first]=twins(lineup).map(k=>+k.at(-1));
  players.forEach((p,i)=>{p.captain=i===first;});
  assert.equal(validateLineup(lineup),lineup);
  assert.throws(()=>validateLineup({...lineup,version:"2.3.0",startMethod:"menu"}),/last copy/);
});

test("the statement for Stream Helper has the fields that it compares, without IDs",()=>{
  const plain=fixture(),f=withIds(structuredClone(plain));
  const statement=x=>{
    const docs=[result(x,"away"),result(x,"home")];
    const book=reconcileProofs(x.book,x.book.games[0],docs);
    return creditStatement(book,book.games[0],docs);
  };
  assert.deepEqual(statement(f).report,statement(plain).report);
});
