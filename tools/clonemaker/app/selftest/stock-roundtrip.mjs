import {writeFile} from "node:fs/promises";
import {testLayer} from "./test-layer.mjs";
import {changePlayer,makeLineup,sampleSeason} from "../ui/season-match.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {profileKey,resolveStockArt} from "../ui/season-art.mjs";
import {readDesigns,shareDesigns} from "../ui/season-share.mjs";

const path=process.argv[2];
if (!path) throw Error("Pass a new path for the private test fixture.");

const sampleLayer=(rgb,alpha)=>testLayer(()=>[...rgb,alpha]);

let b=sampleSeason();
const g=b.games[0];
b=changePlayer(b,g.away,2,{order:0,position:6});
const {lineup}=makeLineup(b,g,{tagSetId:-1,rehearsal:true,starSkills:true,mercy:false,stadium:"DK Jungle",
  away:{port:0,player:"Summit",logo:32},home:{port:5,player:"CPU",logo:0}});
const profiles=new Map();
const name="t02_64x64.png";
for (const t of [lineup.away,lineup.home]) {
  const color=t===lineup.away ? [10,124,91] : [30,91,200];
  for (const source of [2,5]) profiles.set(profileKey("shared",t.teamId,source,"overlay"),{[name]:sampleLayer(color,115)});
  for (const p of t.players.filter(p=>p.sourceCharId===2)) {
    const n=Number(p.number);
    profiles.set(profileKey("player",p.playerId,2,"overlay"),{[name]:sampleLayer([n*4,253-n*3,n*2],100)});
  }
}
const local=resolveStockArt(lineup,b,profiles);
const test=shareDesigns(lineup,{packSha256:"1".repeat(64),hudSha256:"2".repeat(64)},local,true);
const {art}=await readDesigns(JSON.parse(JSON.stringify(test)),async()=>{});
await writeFile(path,JSON.stringify({lineup,hud:startingHud(lineup),art}),{flag:"wx",mode:0o600});
