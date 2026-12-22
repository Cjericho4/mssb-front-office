import {writeFile} from "node:fs/promises";
import {crc32,deflateSync} from "node:zlib";
import {changePlayer,makeLineup,sampleSeason} from "../ui/season-match.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {profileKey,resolveStockArt} from "../ui/season-art.mjs";
import {readDesigns,shareDesigns} from "../ui/season-share.mjs";

const path=process.argv[2];
if (!path) throw Error("Pass a new path for the private test fixture.");

function chunk(type,data) {
  const size=Buffer.alloc(4),crc=Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const bytes=Buffer.concat([Buffer.from(type),data]);
  crc.writeUInt32BE(crc32(bytes));
  return Buffer.concat([size,bytes,crc]);
}

function sampleLayer(rgb,alpha) {
  const h=Buffer.alloc(13);
  h.writeUInt32BE(64);
  h.writeUInt32BE(64,4);
  h[8]=8;
  h[9]=6;
  const pixels=Buffer.alloc(257*64);
  for (let y=0;y<64;y++) for (let x=0;x<64;x++)
    pixels.set([...rgb,alpha],257*y+1+4*x);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",h),
    chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]).toString("base64");
}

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
