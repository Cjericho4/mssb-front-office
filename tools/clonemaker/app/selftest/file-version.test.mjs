import {test} from "node:test";
import assert from "node:assert/strict";
import {validateBook} from "../ui/league-book.mjs";
import {sampleSeason,checkMatchup} from "../ui/season-match.mjs";
import {readDesigns} from "../ui/season-share.mjs";

test("a newer season backup names its format and the formats this app reads",()=>{
  const book=sampleSeason();
  assert.equal(validateBook(structuredClone(book)).format,"mssb-league-season-v2");
  for (const n of [3,12]) assert.throws(()=>validateBook({...book,format:"mssb-league-season-v"+n}),
    e=>e.message.includes("format "+n) && e.message.includes("1 and 2") && /newer Front Office/.test(e.message));
  for (const format of [undefined,null,3,"","mssb-league-season-v0","mssb-league-season-v","mssb-league-season-v3x","other-v3"])
    assert.throws(()=>validateBook({...book,format}),/valid season/);
  assert.throws(()=>validateBook(null),/valid season/);
});

test("the wrong Front Office file points to the right command",async()=>{
  const book=sampleSeason();
  for (const format of ["mssb-stock-matchup-v1","mssb-league-designs-v1"])
    assert.throws(()=>validateBook({format}),/Open matchup/);
  assert.throws(()=>checkMatchup(book),/Restore backup/);
  await assert.rejects(readDesigns(book),/Restore backup/);
});

test("a newer matchup or design file names its format",async()=>{
  assert.throws(()=>checkMatchup({format:"mssb-stock-matchup-v2"}),/format 2.*newer Front Office/);
  await assert.rejects(readDesigns({format:"mssb-league-designs-v3"}),/format 3.*newer Front Office/);
  await assert.rejects(readDesigns({format:"other"}),/Open Matchup.json/);
});
