import {Server} from 'socket.io';
import {createServer} from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const read=p=>fs.readFileSync(p,'utf8');
import {fileURLToPath} from "node:url";
import {changePlayer,makeLineup,sampleSeason} from "../ui/season-match.mjs";
process.chdir(fileURLToPath(new URL("../",import.meta.url)));
const b=sampleSeason(),g=b.games[0];
const book=changePlayer(b,g.away,2,{order:0,position:6});
const {lineup}=makeLineup(book,g,{tagSetId:-1,rehearsal:true,starSkills:true,mercy:false,stadium:"DK Jungle",
  away:{port:0,player:"Summit",logo:32},home:{port:5,player:"CPU",logo:0}});
const liveId='1abce4';
const park=lineup.stadium.toLowerCase().replace(" ","_");
const board=(s)=>({rioName:s.player,port:s.port,rio_captainIndex:s.players.findIndex(p=>p.captain),
  batting_hands:s.players.map(p=>+(p.battingHand==="Left")),fielding_hands:s.players.map(p=>+(p.fieldingHand==="Left")),
  character:Object.fromEntries(s.players.map((p,i)=>[i,{name:p.character,is_starred:p.superstar,position:["P","C","1B","2B","3B","SS","LF","CF","RF"][p.fieldingPosition]}]))});
const score={game_id:liveId,restored:false,game_over:false,game_completed:false,
  home_team:2,score_left:0,score_right:0,inning:1,half_inning:"Top",innings_selected:9,
  tag_set:lineup.tagSetId,stadium:park,outs:0,balls:0,strikes:0,batter:"DK",pitcher:"Mario",
  batter_roster_index:0,pitcher_roster_index:0,player:{1:board(lineup.away),2:board(lineup.home)}};
const server=createServer();
const io=new Server(server,{transports:["websocket"]});
let events=[],errors=[];
io.on('connection',socket=>{socket.onAny((key,...args)=>{events.push([key,args[0]]);});socket.on('v1.state.get',(data,callback)=>callback(score));});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(5260,'127.0.0.1',resolve);});
const html=read("overlay/cards.html").replace("__SOCKET_LICENSE__",read("overlay/LICENSE.socket.io-client.txt"))
  .replace("__SOCKET_CLIENT__",()=>read("overlay/socket.io-4.7.5.min.js").split("//# sourceMappingURL=")[0])
  .replace("__STATE_MODULE__",()=>read("ui/season-overlay.mjs"))
  .replace("__CONFIG__",Buffer.from(JSON.stringify({lineup,liveId})).toString("base64"));
let direct=null,unavailable=false;
const frame=()=>({game:liveId,event:"47a",inning:1,half:0,batter:score.batter_roster_index,
  pitcher:score.pitcher_roster_index,diamond:score.pitcher_roster_index,
  away:score.score_left,home:score.score_right,...direct});
const local=createServer((req,res)=>{
  if(req.url==='/test/'){
    res.writeHead(200,{'Content-Type':'text/html'}).end(html);
  }else if(req.url==='/test/frame'){
    res.writeHead(unavailable?503:200,{'Content-Type':'application/json','Cache-Control':'no-store'})
      .end(unavailable?'':JSON.stringify(frame()));
  }else res.writeHead(404).end();
});
await new Promise((resolve,reject)=>{local.once('error',reject);local.listen(0,'127.0.0.1',resolve);});
const base="http://127.0.0.1:"+local.address().port+"/test/";
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath()});
  const page=await browser.newPage({viewport:{width:980,height:155}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error' && !e.text().includes('503 (Service Unavailable)'))errors.push(e.text().slice(0,130));});
  page.setDefaultTimeout(4500);
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.goto(base);
  const active=()=>page.waitForSelector('#players',{state:'visible'});
  const clear=()=>page.waitForSelector('#players',{state:'hidden'});
  const change=()=>io.emit("v1.state.set",{key:'score.1',value:score});
  const check=async()=>{await active();for (const [i,p] of [[0,lineup.away.players[score.batter_roster_index]],[1,lineup.home.players[frame().pitcher]]]){
    await page.waitForFunction(([i,name])=>document.querySelectorAll('.name')[i].textContent===name,[i,p.displayName]);
    assert.equal(await page.locator('.mark').nth(i).textContent(),p.number);
  }};
  await check();
  const pick=(s,i)=>{const rc=score.player[2].character; [rc[score.pitcher_roster_index].position,rc[i].position]=[rc[i].position,rc[score.pitcher_roster_index].position];score.pitcher_roster_index=i;score.pitcher=s.players[i].character;change();};
  for(const i of [0,1,2,3,4,5,6,7,8].filter(i=>lineup.home.players[i].character==='DK')){
    pick(lineup.home,i);await check();
    for(const j of [0,1,2,3,4,5,6,7,8].filter(i=>lineup.away.players[i].character==='DK')){
       score.batter_roster_index=j;change();await check();
    }
  }
  const next=lineup.home.players.findIndex((p,i)=>p.character==='DK' && i!==score.pitcher_roster_index);
  assert(next>=0);
  direct={pitcher:next};await check();
  direct={pitcher:next,diamond:next};await clear();
  pick(lineup.home,next);await check();
  direct={game:"a"};await clear();direct=null;await check();
  unavailable=true;await clear();unavailable=false;await check();
  for(const [key,value] of [["game_id","aaa"],["game_completed",true],["restored",true],["stadium","mario_stadium"]]){
    const before=score[key];score[key]=value;change();await clear();score[key]=before;change();await active();
  }
  score.player[1].rioName="Fake";change();await clear();score.player[1].rioName=lineup.away.player;change();await check();
  io.disconnectSockets(true);await clear();
  assert.deepEqual(errors,[]);assert(events.length>=18);for(const event of events)assert.deepEqual(event,['v1.state.get',{key:'score.1'}]);
  console.log('PASS 3 vs 2 DK all pairings, direct pitcher during stale positions, 503, stale, restored, game completed, park, account and disconnect cleared.',events.length,'local read-only events');
}finally{await browser?.close();await io.close();local.close();}
