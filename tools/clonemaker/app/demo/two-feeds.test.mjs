// Two streamers on one computer, each with its own Stream Helper, label feed and game.
// Production uses 127.0.0.1:5260. This test moves each page to its own port and changes nothing else.
import {Server} from "socket.io";
import {createServer} from "node:http";
import {chromium} from "playwright-core";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import {changePlayer,makeLineup,sampleSeason} from "../ui/season-match.mjs";
process.chdir(fileURLToPath(new URL("../",import.meta.url)));
const read=p=>fs.readFileSync(p,"utf8");
const positions=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const seats={tagSetId:-1,rehearsal:true,starSkills:true,mercy:false,stadium:"DK Jungle",
  away:{port:0,player:"Summit",logo:32},home:{port:5,player:"CPU",logo:0}};
const listen=(server,port=0)=>new Promise((ok,no)=>{server.once("error",no);server.listen(port,"127.0.0.1",ok);});
const board=s=>({rioName:s.player,port:s.port,rio_captainIndex:s.players.findIndex(p=>p.captain),
  batting_hands:s.players.map(p=>+(p.battingHand==="Left")),fielding_hands:s.players.map(p=>+(p.fieldingHand==="Left")),
  character:Object.fromEntries(s.players.map((p,i)=>[i,{name:p.character,is_starred:p.superstar,position:positions[p.fieldingPosition]}]))});

async function streamer(browser,book,liveId,batter) {
  const {lineup}=makeLineup(book,book.games[0],seats);
  const start=lineup.home.players.findIndex(p=>p.fieldingPosition===0);
  const me={lineup,liveId,gets:0,errors:[],direct:null};
  const score=me.score={game_id:liveId,restored:false,game_over:false,game_completed:false,
    home_team:2,score_left:0,score_right:0,inning:1,half_inning:"Top",innings_selected:9,
    tag_set:-1,stadium:"dk_jungle",outs:0,balls:0,strikes:0,
    batter:lineup.away.players[batter].character,pitcher:lineup.home.players[start].character,
    batter_roster_index:batter,pitcher_roster_index:start,player:{1:board(lineup.away),2:board(lineup.home)}};
  me.startHelper=async()=>{
    me.io=new Server(createServer(),{transports:["websocket"]});
    me.io.on("connection",s=>s.on("v1.state.get",(msg,reply)=>{
      assert.deepEqual(msg,{key:"score.1"});
      me.gets++;
      reply(score);
    }));
    await listen(me.io.httpServer,me.port ?? 0);
    me.port=me.io.httpServer.address().port;
  };
  me.stopHelper=()=>me.io.close();
  me.set=change=>{Object.assign(score,change);me.io.emit("v1.state.set",{key:"score.1",value:score});};
  await me.startHelper();
  const source=read("overlay/cards.html").replace("__SOCKET_LICENSE__",read("overlay/LICENSE.socket.io-client.txt"))
    .replace("__SOCKET_CLIENT__",()=>read("overlay/socket.io-4.7.5.min.js").split("//# sourceMappingURL=")[0])
    .replace("__STATE_MODULE__",()=>read("ui/season-overlay.mjs"))
    .replace("__CONFIG__",Buffer.from(JSON.stringify({lineup,liveId})).toString("base64"));
  assert.equal(source.split("//127.0.0.1:5260").length,3);
  const html=source.replaceAll("//127.0.0.1:5260","//127.0.0.1:"+me.port);
  me.frame=()=>({game:liveId,event:"47a",inning:score.inning,half:0,batter:score.batter_roster_index,
    pitcher:score.pitcher_roster_index,diamond:score.pitcher_roster_index,away:score.score_left,home:score.score_right,...me.direct});
  me.startFeed=async()=>{
    me.feed=createServer((req,res)=>{
      if (req.url==="/feed/") res.writeHead(200,{"Content-Type":"text/html"}).end(html);
      else if (req.url==="/feed/frame") res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(me.frame()));
      else res.writeHead(404).end();
    });
    await listen(me.feed,me.feedPort ?? 0);
    me.feedPort=me.feed.address().port;
  };
  me.stopFeed=()=>new Promise(ok=>{me.feed.close(ok);me.feed.closeAllConnections();});
  await me.startFeed();
  const base="http://127.0.0.1:"+me.feedPort+"/feed/";
  me.context=await browser.newContext({viewport:{width:980,height:155}});
  const page=me.page=await me.context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror",e=>me.errors.push(e.message));
  await page.route("**/*",r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.clock.install();
  await page.goto(base);
  me.shows=(b=score.batter_roster_index,p=score.pitcher_roster_index)=>page.waitForFunction(want=>
    !document.querySelector("#players").hidden &&
    JSON.stringify([...document.querySelectorAll(".mark,.name")].map(n=>n.textContent))===want,
    JSON.stringify([lineup.away.players[b],lineup.home.players[p]].flatMap(x=>[x.number,x.displayName])));
  me.hides=()=>page.waitForSelector("#players",{state:"hidden"});
  // Two later answers must leave the labels hidden. One answer could still be in flight.
  me.staysHidden=async()=>{
    await me.hides();
    for (const seen=me.gets;me.gets<seen+2;) {me.set({});await new Promise(ok=>setTimeout(ok,50));}
    await new Promise(ok=>setTimeout(ok,400));
    assert.equal(await page.locator("#players").isVisible(),false);
  };
  // Record every change on this page. The other stream must cause none.
  me.record=()=>page.evaluate(()=>{
    const node=document.querySelector("#players");
    window.log=[];
    window.watcher=new MutationObserver(()=>{
      const now=node.hidden ? "hidden" : [...node.querySelectorAll(".mark,.name")].map(n=>n.textContent).join("|");
      if (now!==window.log.at(-1)) window.log.push(now);
    });
    window.watcher.observe(node,{attributes:true,childList:true,subtree:true,characterData:true});
  });
  me.changes=()=>page.evaluate(()=>{window.watcher.disconnect();return window.log;});
  return me;
}

async function interrupt(a,b) {
  const steady=[b.lineup.away.players[b.score.batter_roster_index],b.lineup.home.players[b.score.pitcher_roster_index]]
    .flatMap(p=>[p.number,p.displayName]).join("|");
  await b.record();
  // A stale report: the other game, the last game, then a finished game.
  for (const [key,value] of [["game_id",b.liveId],["game_id",a.lineup.startGameId],["game_completed",true],["game_over",true]]) {
    const before=a.score[key];
    a.set({[key]:value});await a.staysHidden();
    a.set({[key]:before});await a.shows();
  }
  a.direct={game:b.liveId};await a.hides();
  a.direct=null;await a.shows();
  // Stream Helper answers, but the game has not moved for 90 seconds.
  await a.page.clock.fastForward(91000);
  await a.staysHidden();
  a.set({balls:a.score.balls+1});await a.shows();
  // One dropped connection, then a full restart. A restored board is not live.
  a.io.disconnectSockets(true);await a.hides();await a.shows();
  await a.stopHelper();await a.hides();
  a.score.restored=true;
  await a.startHelper();await a.staysHidden();
  a.set({restored:false});await a.shows();
  // The label feed stops and returns on the same address.
  await a.stopFeed();await a.hides();
  await a.startFeed();await a.shows();
  // Our Stream Helper names the new pitcher and blanks the field while Rio's map lags.
  const rows=a.score.player[2].character,old=a.score.pitcher_roster_index;
  const next=a.lineup.home.players.findIndex((p,i)=>i!==old && p.character===a.lineup.home.players[old].character);
  const i=next<0 ? (old+1)%9 : next;
  const map=Object.values(rows).map(r=>r.position);
  Object.values(rows).forEach(r=>{r.position="";});
  a.direct={diamond:old};
  a.set({pitcher_roster_index:i,pitcher:a.lineup.home.players[i].character});await a.shows();
  [map[old],map[i]]=[map[i],map[old]];
  Object.values(rows).forEach((r,n)=>{r.position=map[n];});
  a.direct=null;
  a.set({});await a.shows();
  assert.equal(a.score.pitcher_roster_index,i);
  const changes=await b.changes();
  assert(changes.every(x=>x===steady),"the other stream changed: "+JSON.stringify(changes));
  await b.shows();
}

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath()});
const open=[];
try {
  const plain=sampleSeason();
  const book=changePlayer(plain,plain.games[0].away,2,{order:0,position:6});
  open.push(await streamer(browser,book,"1abce4",0));
  open.push(await streamer(browser,plain,"2bcdf5",3));
  const [one,two]=open;
  assert.notEqual(one.port,two.port);
  assert.notEqual(one.lineup.away.players[0].displayName,two.lineup.away.players[3].displayName);
  await Promise.all([one.shows(),two.shows()]);
  await interrupt(one,two);
  await interrupt(two,one);
  // One game ends. The other continues.
  one.set({game_completed:true});await one.staysHidden();
  two.set({strikes:1});await two.shows();
  for (const s of open) assert.deepEqual(s.errors,[]);
  console.log("PASS two streams: stale reports, 90 s freeze, socket drop, restart, feed restart and hidden field map in each direction");
} finally {
  await browser.close();
  for (const s of open) {await s.io.close();s.feed.close();s.feed.closeAllConnections();}
}
