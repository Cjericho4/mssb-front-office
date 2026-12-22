import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {captainSlots} from "../ui/rio-roster.mjs";
import {createSeason,lockSeason,stadiums} from "../ui/league-book.mjs";
import {addSeries} from "../ui/season-series.mjs";
import {registerClub,makeLineup,saveSnapshot,validateSnapshots} from "../ui/season-match.mjs";
import {startingHud} from "../ui/stock-hud.mjs";

const output=process.argv[2];
if (!output) throw Error("Choose a new folder for the private rehearsal inputs.");
mkdirSync(output,{mode:0o700});
const write=(name,value)=>writeFileSync(join(output,name+".json"),JSON.stringify(value),{mode:0o600,flag:"wx"});
const captains=[...captainSlots,2,9];
const others=Array.from({length:54},(_,n)=>n).filter(n=>!captainSlots.has(n));
assert.equal(others.length,42);
const covered=new Set();
let book=createSeason("Fourteen clubs · Coverage only",{allStar:true});
for (let i=0;i<14;i++) {
  const four=[captains[i],...others.slice(i*3,i*3+3)];
  const filler=others[((i+1)*3)%42];
  const sources=[...four,filler,...four];
  const code="T"+String(i+1).padStart(2,"0");
  const players=[...sources,others[(i*3+4)%42]].map((source,j)=>({source,number:String(j+1),
    label:code+" · "+String.fromCharCode(65+j),field:+(j>=5),bat:(i+j)%2}));
  book=registerClub(book,{name:"Test club "+(i+1),code,rio:"Local"+(i+1),primary:"#123456",secondary:"#fedcba",
    kind:"fixed",stadium:stadiums[Math.floor(i/2)%stadiums.length],players});
  const t=book.teams[i];
  t.rows.forEach((r,j)=>{
    r.pos=(j+i+1)%9;
    r.captain=j===(i%2 ? 0 : 5);
  });
  assert.equal(t.rows[5].source,t.rows[0].source);
  for (const c of four) covered.add(c);
}
assert.equal(covered.size,54);
book=lockSeason(book);
for (let i=0;i<7;i++) {
  const t=i*2;
  book=addSeries(book,book.teams[t].league.teamId,book.teams[t+1].league.teamId);
  const game=book.games.at(-3);
  function controller(n,human) {
    return {player:human ? book.teams[n].player : "CPU",port:human ? 0 : 5,logo:4*[...captainSlots].indexOf(captains[n])};
  }
  const {lineup}=makeLineup(book,game,{tagSetId:-1,stadium:stadiums[i%6],rehearsal:true,starSkills:true,mercy:false,
    away:controller(t+1,i%2===0),home:controller(t,i%2!==0)});
  book=saveSnapshot(book,game,lineup);
  const art=Object.fromEntries([...lineup.away.players,...lineup.home.players].map(p=>[p.playerId,{kit:{},individual:{}}]));
  write(String(i+1).padStart(2,"0"),{lineup,hud:startingHud(lineup),art});
}
write("matrix.season",validateSnapshots(book));
console.log("Prepared seven private matchups, all 54 native sources paired on the same side, both P1 orientations and all six stadiums. No game launched.");
