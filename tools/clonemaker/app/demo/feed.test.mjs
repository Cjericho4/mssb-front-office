import {createServer} from "node:http";
import {chromium} from "playwright-core";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import fs from "node:fs";

const {LEAGUE_TEST_ROOT:root,LEAGUE_TEST_URL:url,MSSB_SAMPLE:sample}=process.env;
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]{36}\/$/);
const {lineup}=JSON.parse(fs.readFileSync(resolve(sample,"Matchup.json"),"utf8"));
const file=resolve(root,"HudFiles","decoded.hud.json");
const hud=JSON.parse(fs.readFileSync(file,"utf8"));
assert.equal(lineup.rehearsal,true);
assert.equal(hud["Event Num"],"0a");
assert.equal(hud["Pitcher Roster Loc"],0);
const flush=()=>fs.writeFileSync(file,JSON.stringify(hud));
const board=(s)=>({rioName:s.player,port:s.port,rio_captainIndex:s.players.findIndex(p=>p.captain),
  batting_hands:s.players.map(p=>+(p.battingHand==="Left")),fielding_hands:s.players.map(p=>+(p.fieldingHand==="Left")),
  character:Object.fromEntries(s.players.map((p,i)=>[i,{name:p.character,is_starred:p.superstar,
     position:["P","C","1B","2B","3B","SS","LF","CF","RF"][p.fieldingPosition]}]))});
const score={game_id:hud.GameID,restored:false,game_over:false,game_completed:false,
  home_team:2,score_left:0,score_right:0,inning:1,half_inning:"Top",innings_selected:9,
  tag_set:lineup.tagSetId,stadium:lineup.stadium.toLowerCase().replace(" ","_"),outs:0,balls:0,strikes:0,
  batter:lineup.away.players[0].character,pitcher:lineup.home.players[0].character,
  batter_roster_index:0,pitcher_roster_index:0,player:{1:board(lineup.away),2:board(lineup.home)}};
const calls=[];
const server=createServer((req,res)=>{
  calls.push([req.method,req.url]);
  res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(score));
});
await new Promise((ok,no)=>{server.once("error",no);server.listen(5260,"127.0.0.1",ok);});
let browser;
try {
  const html=await (await fetch(url)).text();
  const data=JSON.parse(Buffer.from(html.match(/atob\("([A-Za-z0-9+/=]+)"\)/)[1],"base64").toString());
  for (const id of [lineup.bookId,lineup.gameId,lineup.home.teamId,...lineup.away.players.map(p=>p.playerId)]) {
    assert(!JSON.stringify(data).includes(id));
  }
  const {score:boardView,...projection}=await (await fetch(url+"frame")).json();
  assert.equal(boardView.game_id,hud.GameID);
  assert.deepEqual(projection,{game:hud.GameID,event:"0a",inning:1,half:0,runners:[-1,-1,-1],
    batter:0,pitcher:0,diamond:0,away:0,home:0});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath()});
  const page=await browser.newPage({viewport:{width:880,height:130}});
  page.setDefaultTimeout(4500);
  await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
  await page.goto(url);
  const show=async i=>{
    const p=lineup.home.players[i];
    await page.waitForFunction(([name,number])=>!document.querySelector("#players").hidden &&
      document.querySelectorAll(".name")[1].textContent===name &&
      document.querySelectorAll(".mark")[1].textContent===number,[p.displayName,p.number]);
  };
  const hide=()=>page.waitForSelector("#players",{state:"hidden"});
  await show(0);
  const copies=lineup.home.players.flatMap((p,i)=>p.character==="DK"?[i]:[]);
  assert.equal(copies.length,2);
  for(const i of copies){
    hud["Pitcher Roster Loc"]=i;
    hud["Event Num"]="47a";
    flush();
    await show(i);
    const old=score.pitcher_roster_index;
    const pos="Fielding Position";
    hud["Home Roster "+old][pos]=hud["Home Roster "+i][pos];
    hud["Home Roster "+i][pos]="P";
    hud["Event Num"]="47b";
    flush();
    await hide();
    for(const j of [old,i])score.player[2].character[j].position=hud["Home Roster "+j][pos];
    score.pitcher_roster_index=i;
    score.pitcher="DK";
    await show(i);
  }
  fs.writeFileSync(file,"{");await hide();flush();await show(copies[1]);
  const stat=resolve(root,"StatFiles","MarioSuperstarBaseball");
  fs.mkdirSync(stat,{recursive:true});
  fs.writeFileSync(resolve(stat,"decoded.test_"+hud.GameID+".json"),"{}");
  await hide();
  assert(calls.length>=3 && calls.every(([method,url])=>method==="GET" && url==="/api/v1/state?key=score.1"));
  console.log("Native feed, opening, two simulated pitcher changes, stale map, partial HUD and report stop passed");
}finally{
  await browser?.close();
  server.close();
}
