import test from "node:test";
import assert from "node:assert/strict";
import {sampleSeason,changePlayer} from "../ui/season-match.mjs";
import {captainSlots} from "../ui/rio-roster.mjs";
import {profileKey} from "../ui/season-art.mjs";
import {rioRoster,clubUniforms,readRioRoster} from "../ui/season-rio.mjs";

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

test("uniforms follow the player and split only where home and away differ",()=>{
  const [dk]=team.rows.filter(r=>r.source===2),other=team.rows.find(r=>r.source===4);
  const profiles=art([
    [profileKey("player",dk.playerId,2),{"t03_64x64.png":png}],
    [profileKey("home",id,4),{"t01_64x64.png":png}]]);
  const {names,uniforms}=clubUniforms(book,id,profiles);
  assert.deepEqual(Object.keys(names).sort(),[dk.playerId,other.playerId].sort());
  const [both]=names[dk.playerId];
  assert.match(both,/^beacon-19-[0-9a-f]{4}$/);
  assert.equal(uniforms[both].character,2);
  const [home,away]=names[other.playerId];
  assert.match(home,/-home$/);
  assert.equal(away,undefined);
  const r=rioRoster(book,id,{uniforms:names});
  const row=r.Players.find(p=>p["Player ID"]===dk.playerId);
  assert.equal(row["Home Uniform"],both);
  assert.ok(!Object.hasOwn(row,"Away Uniform"));
  // Only home art: the home uniform is worn on the road too. Only away art: the player is plain at home.
  assert.equal(r.Players.find(p=>p["Player ID"]===other.playerId)["Home Uniform"],home);
  const road=clubUniforms(book,id,art([[profileKey("away",id,4),{"t01_64x64.png":png}]]));
  const away1=rioRoster(book,id,{uniforms:road.names}).Players.find(p=>p["Player ID"]===other.playerId);
  assert.match(away1["Away Uniform"],/-away$/);
  assert.ok(!Object.hasOwn(away1,"Home Uniform"));
  assert.ok(!/"(Away )?Look"/.test(JSON.stringify([r,away1])));
});

const file=(change=()=>{},b=book)=>{
  const doc=JSON.parse(JSON.stringify(rioRoster(b,id,{logo:9})));
  change(doc);
  return doc;
};

test("an unchanged roster comes back without a change",()=>{
  const r=readRioRoster(book,file());
  assert.equal(r.teamId,id);
  assert.deepEqual(r.changes,[]);
  assert.deepEqual(r.book,book);
});

test("rosters with the old and the new names of the uniform keys are read alike",()=>{
  for (const [home,away] of [["Look","Away Look"],["Home Uniform","Away Uniform"]]) {
    const r=readRioRoster(book,file(d=>{
      Object.assign(d.Players[1],{[home]:"beacon-19-04f5-home",[away]:"beacon-19-04f5-away"});
      d["Texture Pack"]={Name:"Harbor Lights",SHA256:"a".repeat(64)};
    }));
    assert.deepEqual(r.changes,[]);
    assert.deepEqual(r.book,book);
    assert.ok(!JSON.stringify(rioRoster(r.book,id)).includes("Look"));
  }
});

test("Rio decides order, positions, hands, captain and Superstars, and nothing else",()=>{
  const r=readRioRoster(book,file(d=>{
    const p=d.Players;
    p.splice(0,0,p.splice(8,1)[0]);
    [p[1]["Fielding Position"],p[2]["Fielding Position"]]=[p[2]["Fielding Position"],p[1]["Fielding Position"]];
    p[3]["Batting Hand"]=1-p[3]["Batting Hand"];
    p[4].Superstar=1;
    p[5]["Player Name"]="Changed";
    p[5]["Jersey Number"]="99";
    d.Name="Other name";
  }));
  const next=r.book.teams.find(t=>t.league.teamId===id);
  assert.deepEqual(next.rows.map(x=>x.playerId),[8,0,1,2,3,4,5,6,7].map(i=>team.rows[i].playerId));
  assert.deepEqual([next.rows[1].pos,next.rows[2].pos],[team.rows[1].pos,team.rows[0].pos]);
  assert.equal(next.rows[4].star,true);
  const third=next.rows[3].playerId;
  assert.equal(r.book.hands[third].bat,1-book.hands[third].bat);
  assert.deepEqual(next.league,team.league);
  assert.deepEqual(next.rows.map(x=>[x.label,x.number]).sort(),team.rows.map(x=>[x.label,x.number]).sort());
  assert.ok(r.changes.length>=9);
  assert.deepEqual(rioRoster(r.book,id).Players.map(p=>p["Player ID"]),next.rows.map(x=>x.playerId));
});

test("the reserve can come in for a player",()=>{
  const reserve=book.reserves[id];
  const r=readRioRoster(book,file(d=>{
    const [bench]=d.Bench;
    const out=d.Players[8];
    d.Players[8]={...bench,"Fielding Position":out["Fielding Position"],Superstar:0,Captain:0};
  }));
  assert.equal(r.book.teams.find(t=>t.league.teamId===id).rows[8].playerId,reserve.playerId);
  assert.equal(r.book.reserves[id].playerId,team.rows[8].playerId);
  assert.deepEqual(r.changes.map(c=>c[1]).filter(c=>/bench/.test(c)),["comes in from the bench","goes to the bench"]);
});

test("refuses rosters that would mix up players",()=>{
  const bad=(change,match)=>assert.throws(()=>readRioRoster(book,file(change)),match);
  bad(d=>{d["Roster Format"]=2;},/newer Rio/);
  bad(d=>{d.ID="0".repeat(32);},/does not belong/);
  bad(d=>{d.Players.pop();},/nine batters/);
  bad(d=>{d.Players[2].CharID=10;},/keeps the old player ID/);
  bad(d=>{d.Players[2]["Player ID"]=book.teams[0].rows[0].playerId;},/not on Harbor Lights/);
  bad(d=>{d.Players[2]["Player ID"]=d.Players[1]["Player ID"];d.Players[2].CharID=d.Players[1].CharID;},/twice/);
  bad(d=>{d.Players[2]["Fielding Position"]=d.Players[1]["Fielding Position"];},/same fielding position/);
  bad(d=>{delete d.Players[2]["Fielding Position"];},/no fielding position/);
  bad(d=>{delete d.Players[2]["Batting Hand"];},/both hands/);
  bad(d=>{d.Players.forEach(p=>{p.Captain=0;});},/one captain/);
  bad(d=>{d.Players[2].Superstar="1";},/wrong value/);
  for (const doc of [null,[],{},{"Roster Format":1},{"Roster Format":1,ID:3,Players:[]}])
    assert.throws(()=>readRioRoster(book,doc),/Rosters folder/);
});

test("without player IDs only characters that are unique on the club are found",()=>{
  const single=book.teams[1].rows.findIndex(r=>r.source===4);
  assert.deepEqual(readRioRoster(book,file(d=>{delete d.Players[single]["Player ID"];})).changes,[]);
  const twins=team.rows.map((r,i)=>[r.source,i]).filter(([s])=>s===2).map(([,i])=>i);
  assert.throws(()=>readRioRoster(book,file(d=>{for (const i of twins) delete d.Players[i]["Player ID"];})),/more than one DK/);
});
