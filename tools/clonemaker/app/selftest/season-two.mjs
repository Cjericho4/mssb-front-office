import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {validateBook,lockSeason} from "../ui/league-book.mjs";
import {validateSnapshots} from "../ui/season-match.mjs";
import {draftHeaders,parseDraft} from "../ui/season-draft.mjs";
import {scheduleSeason} from "../ui/season-series.mjs";
import {captainSlots} from "../ui/rio-roster.mjs";
import {stockCharacters} from "../ui/stock-hud.mjs";

const [source,destination]=process.argv.slice(2);
if(!source || !destination) throw Error("Supply a local Season 2 team snapshot and a new empty working directory.");
const clubs=[
  ["Wishlist Bobo's Big Tower","WBT","#163c36","#f9ce66"],
  ["Bombers","BOM","#7c2637","#f8c481"],
  ["Virgins","VIR","#253551","#efe6c5"],
  ["Golf Rules","GLF","#347761","#efe3b1"],
  ["Aglets","AGL","#9a402f","#ffe3af"],
  ["Dingers","DIN","#005755","#d4f1de"],
  ["Fandys","FAN","#952e54","#fff5e7"],
  ["Cheesesteaks","CHS","#1a425c","#ecba50"],
  ["Domolition Crew","DOM","#333d75","#ecedff"],
  ["Monkeys","MON","#67442d","#f4bd49"],
  ["Oogy Gooners","OOG","#59386d","#eef9d3"],
  ["Lobsters","LOB","#a42c31","#fdf4e8"],
  ["Wet Blankets","WET","#245c70","#c3e4ed"],
  ["Swingers","SWG","#823738","#fdf1d3"]
];
const {data}=JSON.parse(readFileSync(source,"utf8"));
assert.equal(data.length,14);
const inputs=[draftHeaders];
const map=[["season","leagueClubId","leaguePlayerId","deskPlayerId","club","nativeId","leagueCharacter","publishedPitchingHand"]];
const keys=new Set();
const clubIds=new Set();
for(const [name,code,primary,secondary] of clubs){
  const {team}=data.find(row=>row.team.teamName===name);
  assert(!clubIds.has(team.teamId) && /^[a-f0-9-]{36}$/.test(team.teamId));
  clubIds.add(team.teamId);
  const kind=team.stadiumName==="Wild Card Stadium"?"wild":team.stadiumName==="Flex Stadium"?"flex":"fixed";
  const park=({"Peach Gardens":"Peach Garden","Donkey Kong Jungle":"DK Jungle",
    "Flex Stadium":"","Wild Card Stadium":"Mario Stadium"})[team.stadiumName]??team.stadiumName;
  const picks=Array.from({length:10},(_,i)=>team["character"+(i+1)]);
  assert.deepEqual(picks.map(p=>p.characterId).sort(),team.rosterCharacters.map(p=>p.characterId).sort());
  const sources=picks.map(p=>stockCharacters.indexOf(p.originalName==="Bowser(R)"?"Bowser":p.originalName));
  const eligible=sources.slice(0,9).find(n=>captainSlots.has(n));
  assert(eligible!==undefined);
  const captain=sources.slice(0,9).lastIndexOf(eligible);
  const used=new Set();
  for(const [i,pick] of picks.entries()){
    const sourceId=sources[i];
    const {characterId:id,originalName,pitchingHand}=pick;
    assert(Number.isSafeInteger(id) && id>0 && !keys.has(id) && pick.teamId===team.teamId);
    keys.add(id);
    assert(sourceId>=0 && [null,"Right","Left"].includes(pitchingHand));
    const personal=randomUUID();
    let n=id%100;
    while(used.has(n)) n=(n+1)%100;
    used.add(n);
    const jersey=String(n).padStart(2,"0");
    const nameplate=originalName+" "+id;
    inputs.push([1,code,name,"",primary,secondary,kind,park,i===9?"reserve":i+1,
      sourceId,nameplate,jersey,"R",pitchingHand==="Left"?"L":"R",captain===i?"yes":"",personal]);
    map.push([2,team.teamId,id,personal,code,sourceId,originalName,pitchingHand??""]);
  }
}
assert.equal(keys.size,140);
function csv(records) {
  return records.map(row=>row.map(value=>{
    const cell=String(value);
    assert(!/^[=+@-]|[\r\n\0]/u.test(cell));
    return /[",]/.test(cell)?'"'+cell.replaceAll('"','""')+'"':cell;
  }).join(",")).join("\r\n")+"\r\n";
}
const draft=csv(inputs);
const sample=scheduleSeason(lockSeason(parseDraft(draft,"Season 2 rosters · practice only")));
assert.equal(sample.games.length,273);
assert.equal(sample.teams[0].league.teamId,sample.games[0].home);
assert.equal(sample.teams.at(-1).league.teamId,sample.games[0].away);
const backup=JSON.stringify(sample);
const copy=validateSnapshots(validateBook(JSON.parse(backup)));
assert.equal(copy.draft.length,140);
for(const [season,club,id,pid,code,sourceId,originalName,arm] of map.slice(1)){
  const target=copy.teams.find(t=>t.league.abbreviation===code);
  const pick=copy.draft.find(r=>r.playerId===pid);
  assert.equal(pick.teamId,target.league.teamId);
  assert.equal(pick.source,sourceId);
  assert.equal(copy.hands[pid].field,Number(arm==="Left"));
}
for(const [file,body] of [["Season-2-rosters.csv",draft],["Season-2-ids.csv",csv(map)],["Season-2-Practice.season.json",backup]]){
  writeFileSync(join(destination,file),body,{flag:"wx",mode:0o600});
}
console.log("Verified 14 public rosters, 140 unique league IDs and local player IDs, 14 stadium rights and 273 example games.");
