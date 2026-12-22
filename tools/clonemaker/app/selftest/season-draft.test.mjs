import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {draftHeaders,draftGuide,parseDraft} from "../ui/season-draft.mjs";
import {lockSeason,validateBook} from "../ui/league-book.mjs";
import {scheduleSeason} from "../ui/season-series.mjs";
import {roster} from "../ui/league-transactions.mjs";
import {newId} from "../ui/league.mjs";

const csv=readFileSync(new URL("../docs/season-draft-template.csv",import.meta.url),"utf8");
const [header,...lines]=csv.trimEnd().split(/\r?\n/);
const parse=text=>parseDraft(text,"Winter");
function edit(...changes) {
  const rows=lines.map(line=>line.split(","));
  for (const [index,key,value] of changes) rows[index][draftHeaders.indexOf(key)]=value;
  return [header,...rows.map(row=>row.join(","))].join("\n");
}

test("the template creates an independent unlocked season with ten distinct players per club",()=>{
  assert.equal(draftHeaders.join(","),header);
  assert.match(draftGuide,/version 1/);
  const book=parse(csv),again=parse(csv);
  assert.equal(book.name,"Winter");
  assert.equal(book.allStar,true);
  assert.equal(book.locked,false);
  assert.deepEqual(book.games,[]);
  assert.notEqual(book.id,again.id);
  assert.notEqual(book.teams[0].rows[0].playerId,again.teams[0].rows[0].playerId);
  assert.equal(book.teams.length,2);
  const [a,b]=book.teams;
  assert.equal(book.venues[a.league.teamId].stadium,"Mario Stadium");
  assert.equal(book.venues[b.league.teamId].kind,"flex");
  assert.equal(book.venues[b.league.teamId].stadium,undefined);
  assert.deepEqual(a.rows.map(r=>r.source),[2,3,2,39,2,1,40,5,6]);
  assert.deepEqual(a.rows.map(r=>r.pos),[0,1,2,3,4,5,6,7,8]);
  assert.equal(a.rows[0].number,"07");
  assert.equal(book.reserves[a.league.teamId].source,14);
  assert.equal(new Set(book.teams.flatMap(t=>roster(book,t)).map(r=>r.playerId)).size,20);
  validateBook(JSON.parse(JSON.stringify(book)));
});

test("quoted commas, doubled quotes, accent marks, UTF-8 BOM, CRLF and trailing empty IDs",()=>{
  const text=edit([0,"name",'"Élan, ""Ace"""'],[0,"number",'"000"'],[0,"bat","Left"],[0,"throw","Right"])
    .replaceAll("Summit Pines",'"Sommets, Québec"');
  const book=parse("\uFEFF"+text.replaceAll("\n","\r\n")+"\r\n");
  const t=book.teams[0],p=t.rows[0];
  assert.equal(t.league.displayName,"Sommets, Québec");
  assert.equal(p.label,'Élan, "Ace"');
  assert.equal(p.number,"000");
  assert.deepEqual(book.hands[p.playerId],{bat:1,field:0});
});

test("explicit permanent IDs preserve hand assignments for active players and reserves",()=>{
  const a=newId(),b=newId();
  const text=edit([2,"playerId",a.toUpperCase()],[9,"playerId",b],[9,"spot","10"],
    [9,"bat","L"],[0,"captain","false"],[1,"captain","no"],[2,"captain","TRUE"]);
  const book=parse(text);
  assert.equal(book.teams[0].rows[2].playerId,a);
  assert.equal(book.reserves[book.teams[0].league.teamId].playerId,b);
  assert.deepEqual(book.hands[a],{bat:0,field:1});
  assert.deepEqual(book.hands[b],{bat:1,field:0});
  assert.equal(Object.keys(book.hands).length,20);
  assert.deepEqual(book.teams[0].rows.filter(r=>r.captain).map(r=>r.playerId),[a]);
  assert.equal(parse(edit([0,"captain","0"])).teams[0].rows[1].captain,true);
  lockSeason(book);
});

test("14 interleaved clubs with shuffled spots import 140 distinct players before scheduling",()=>{
  const rows=[header];
  for (const line of lines.slice(0,10).reverse()) {
    for (let i=0;i<14;i++) rows.push(line.replace(",PIN,",",X"+i+",").replace("Summit Pines","Club "+i)
      .replace(",fixed,",i===0 ? ",wild," : ",fixed,"));
  }
  const book=parse(rows.join("\n"));
  assert.equal(book.teams.length,14);
  assert.equal(Object.keys(book.hands).length,140);
  assert.equal(book.venues[book.teams[0].league.teamId].kind,"wild");
  assert.ok(book.teams.every(t=>t.rows[0].label==="Aspen" && book.reserves[t.league.teamId].source===14));
  assert.equal(scheduleSeason(lockSeason(book)).games.length,273);
});

test("invalid input reports the source line, including a duplicate ID across clubs",()=>{
  const id=newId();
  for (const [text,pattern] of [
    ["",/Line 1/],[header,/Line 2/],[csv.replace("club","wrong"),/Line 1/],
    [csv.replace("yes,","yes"),/Line 2.*columns/],[csv.replace("yes,","yes,,"),/Line 2.*columns/],
    [csv.replace("Aspen",'"Aspen'),/Line 2.*quoted/],[csv.replace("Aspen",'A"b'),/Line 2.*Quote/],
    [csv.replace("Aspen",'"A"b'),/Line 2.*closing quote/],
    [edit([9,"playerId",id],[11,"playerId",id.toUpperCase()]),/Line 13.*line 11/],
    [edit([1,"captain","1"]),/Line 3.*one captain/],
    [edit([9,"source","9"],[9,"captain","yes"]),/Line 11.*active/],
    [edit([1,"club","Another"]),/Line 3.*line 2/],
    [edit([2,"spot","1"]),/Line 4.*Duplicate spot/],
    [edit([10,"stadium","DK Jungle"]),/Line 12.*Flex/],
    [[header,...lines.slice(0,9)].join("\n"),/Line 2.*9 of 10.*reserve/]
  ]) assert.throws(()=>parse(text),pattern);
  for (const [key,val] of [
    ["version","2"],["code","_"],["club",""],["rio","a b"],["primary","red"],["secondary","#abc"],
    ["venue","indoor"],["stadium",""],["stadium","Toy Field"],["spot","0"],["spot","11"],["source",""],
    ["source","54"],["source","2e0"],["source","dk"],["source","Boo"],["number","1234"],["number","-1"],
    ["name","x".repeat(65)],["bat",""],["throw","both"],["captain","maybe"],["playerId","wrong"]
  ]) assert.throws(()=>parse(edit([0,key,val])),/Line 2/);
});
