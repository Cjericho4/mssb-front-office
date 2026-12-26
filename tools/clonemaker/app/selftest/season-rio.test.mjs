import test from "node:test";
import assert from "node:assert/strict";
import {sampleSeason,changePlayer} from "../ui/season-match.mjs";
import {captainSlots} from "../ui/rio-roster.mjs";
import {profileKey} from "../ui/season-art.mjs";
import {rioRoster,clubLooks} from "../ui/season-rio.mjs";

const book=sampleSeason(),team=book.teams[1],id=team.league.teamId;
const png="iVBORw0KGgo=";
const art=(entries)=>new Map(entries);

test("writes Rio's roster format with the identity as extra keys",()=>{
  const r=rioRoster(book,id,{logo:9});
  assert.equal(r["Roster Format"],1);
  assert.match(r.ID,/^[0-9a-f]{32}$/);
  assert.equal(r.Name,"Harbor Lights");
  assert.equal(r.Logo,9);
  assert.equal(r.Players.length,9);
  assert.deepEqual(r.Players.map(p=>p["Player ID"]),team.rows.map(p=>p.playerId));
  assert.deepEqual(r.Players.map(p=>p["Fielding Position"]).sort(),[0,1,2,3,4,5,6,7,8]);
  assert.equal(r.Players.filter(p=>p.Captain===1).length,1);
  assert.equal(r.Players[1]["Player Name"],"Beacon");
  assert.equal(r.Players[1]["Jersey Number"],"19");
  assert.equal(r.Bench.length,1);
  assert.equal(r.Bench[0]["Player ID"],book.reserves[id].playerId);
  assert.ok(!Object.hasOwn(r.Bench[0],"Fielding Position"));
  assert.ok(!JSON.stringify(r).includes(team.player+'"') || team.player===r.Name);
});

test("leaves the logo out unless somebody chose it, and carries hands and Superstars",()=>{
  const next=changePlayer({...book,hands:{...book.hands,[team.rows[2].playerId]:{bat:1,field:0}}},id,2,{star:true});
  const r=rioRoster(next,id);
  assert.ok(!Object.hasOwn(r,"Logo"));
  assert.deepEqual([r.Players[2]["Batting Hand"],r.Players[2]["Fielding Hand"],r.Players[2].Superstar],[1,0,1]);
  assert.ok(captainSlots.has(r.Players.find(p=>p.Captain).CharID));
});

test("an open spot stays open",()=>{
  const open={...book,locked:false,teams:book.teams.map(t=>t===team ?
    {...t,rows:t.rows.map((r,i)=>i===8 ? {source:null,pos:r.pos,star:false,captain:false} : r)} : t)};
  const last=rioRoster(open,id).Players[8];
  assert.ok(!Object.hasOwn(last,"CharID") && !Object.hasOwn(last,"Player ID"));
});

test("looks follow the player and split only where home and away differ",()=>{
  const [dk]=team.rows.filter(r=>r.source===2),other=team.rows.find(r=>r.source===4);
  const profiles=art([
    [profileKey("player",dk.playerId,2),{"t03_64x64.png":png}],
    [profileKey("home",id,4),{"t01_64x64.png":png}]]);
  const {names,looks}=clubLooks(book,id,profiles);
  assert.deepEqual(Object.keys(names).sort(),[dk.playerId,other.playerId].sort());
  const [both]=names[dk.playerId];
  assert.match(both,/^beacon-19-[0-9a-f]{4}$/);
  assert.equal(looks[both].character,2);
  const [home,away]=names[other.playerId];
  assert.match(home,/-home$/);
  assert.equal(away,undefined);
  const r=rioRoster(book,id,{looks:names});
  const row=r.Players.find(p=>p["Player ID"]===dk.playerId);
  assert.equal(row.Look,both);
  assert.ok(!Object.hasOwn(row,"Away Look"));
});
