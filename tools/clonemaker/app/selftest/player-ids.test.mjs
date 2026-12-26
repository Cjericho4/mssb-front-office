import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./proof-fixture.mjs";
import {checkPlayerIds,recordEvidence} from "../ui/stock-results.mjs";
import {checkLiveStart} from "../ui/season-live.mjs";

// A prototype of Rio writes "Player ID" into every row of a game that was started from two rosters.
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
  assert.throws(()=>start(f),/should be #19 Beacon, but Rio has #63 Jetty/);
  assert.throws(()=>finish(f),/another roster/);
});

test("a missing, foreign or one-sided ID stops the import",()=>{
  const gone=withIds(fixture({menu:true,cpu:true}),rows=>{delete rows["Away Roster 4"]["Player ID"];});
  assert.throws(()=>start(gone),/none at Away Roster 4/);
  const foreign=withIds(fixture({menu:true,cpu:true}),rows=>{rows["Away Roster 4"]["Player ID"]="00000000-0000-4000-8000-000000000001";});
  assert.throws(()=>start(foreign),/not in this lineup/);
  const half=withIds(fixture({menu:true,cpu:true}));
  for (const r of Object.values(half.report["Character Game Stats"])) delete r["Player ID"];
  assert.throws(()=>finish(half),/Only one of the two files/);
});
