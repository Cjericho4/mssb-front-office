// Makes example/season.json: a real season backup with invented clubs, players and results.
// It uses the app's own rules, so Front Office can open the file too. No game was played for it.
// It also holds things that must never be published: practice games, open trades, file fingerprints.
import {writeFileSync} from "node:fs";
import {hasApp} from "./sync-rules.mjs";

if (!hasApp()) throw Error("This only works inside the Front Office repository.");

// The same file every time.
let state=20270101;
const random=()=>{
  state=state+0x6d2b79f5|0;
  let t=Math.imul(state^state>>>15,1|state);
  t=t+Math.imul(t^t>>>7,61|t)^t;
  return ((t^t>>>14)>>>0)/4294967296;
};
crypto.getRandomValues=array=>{
  const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
  for (let i=0;i<bytes.length;i++) bytes[i]=Math.floor(random()*256);
  return array;
};

const ui=new URL("../../clonemaker/app/ui/",import.meta.url);
const load=name=>import(new URL(name,ui));
const {club,createSeason,executeTrade,lockSeason,proposeTrade,rotateReserve,validateBook,vetoTrade}=await load("league-book.mjs");
const {makeLineup,registerClub,saveSnapshot,validateSnapshots}=await load("season-match.mjs");
const {addSeries}=await load("season-series.mjs");
const {recordEvidence,stockLogos}=await load("stock-results.mjs");
const {linkGame}=await load("season-live.mjs");
const {positions}=await load("rio-roster.mjs");

const pick=weights=>{
  let n=random()*weights.reduce((a,b)=>a+b,0);
  return weights.findIndex(w=>(n-=w)<0);
};
// Spots 1 to 3 hold the captain and his copies. Spots 4 to 6 pitch.
const clubs=[
  ["Copper Canyon Comets","CCC","#a4471c","#ffd9a0","DK Jungle",[2,2,2,1,3,14,5,6,17,8],["Biscuit","Gravel","Old Smoke","Lefty Lune","Pocket","Hush","Marigold","Tumble","Fern","Pip"]],
  ["Lantern Bay Herons","LBH","#1d4f7c","#bfe3f2","Peach Garden",[40,2,4,15,3,14,1,18,39,7],["Brick","Moss","Duchess","Button","Skip","Murmur","Stretch","Digger","Ribbon","Sprout"]],
  ["Thistle Hill Goats","THG","#3c6b2f","#f1e6b2","Yoshi Park",[38,38,6,33,15,5,0,17,3,14],["Boulder","Big Boulder","Clover","Wick","Nettle","Sunny","Foreman","Trill","Zip","Whisper"]],
  ["Ironwood Owls","IRO","#4b3a73","#e0d2ff","Bowser Castle",[9,2,9,37,8,16,10,39,4,13],["Anvil","Timber","The Warden","Regent","Peanut","Masque","Coins","Loop","Velvet","Cap"]],
  ["Saltmarsh Kites","SMK","#0f6b66","#ffe08a","Mario Stadium",[3,20,3,34,14,7,11,6,18,24],["Dash","Drift","Breezy","Ember","Vapor","Inch","Reed","Dune","Mudge","Splash"]],
  ["Plum Street Pilots","PSP","#8a2a5a","#ffd1e3","Wario Palace",[10,2,10,15,35,17,2,5,0,40],["Garlic Joe","Rumble","Uncle Lou","Dot","Spruce","Aria","Hammock","Petal","Wrench","Crumb"]]
];
const sides=["away","home"];
const rio=["CanyonFox","HeronHal","GoatMilk77","NightOwlNia","KiteRunnerKo","PlumPilot"];

function register() {
  let book=createSeason("Sample League · Season 1",{allStar:true});
  for (const [n,[name,code,primary,secondary,stadium,sources,names]] of clubs.entries()) {
    const numbers=new Set();
    while (numbers.size<10) numbers.add(Math.floor(random()*99)+1);
    book=registerClub(book,{name,code,rio:rio[n],primary,secondary,kind:n===1 ? "flex" : n===4 ? "wild" : "fixed",
      stadium:n===1 ? "" : stadium,
      players:sources.map((source,i)=>({source,label:names[i],number:String([...numbers][i]),bat:Number(random()<.3),field:Number(random()<.2)}))});
  }
  return lockSeason(book);
}

function schedule(book) {
  const order=book.teams.map(t=>t.league.teamId);
  for (let week=1;week<=5;week++) {
    for (let i=0;i<3;i++) {
      const pair=[order[i],order[5-i]];
      if (week%2) pair.reverse();
      book=addSeries(book,...pair,{week});
    }
    order.splice(1,0,order.pop());
  }
  return book;
}

function prepare(book,index,rehearsal) {
  const game=book.games[index], prior=book.games.filter(g=>g.seriesId===game.seriesId && g.gameNumber<game.gameNumber);
  const settings={agreed:true,tagSetId:rehearsal ? -1 : 41,rehearsal,starSkills:true,mercy:false,startMethod:"menu"};
  for (const [i,side] of sides.entries()) {
    const id=game[side], n=game.gameNumber;
    if (n===3) book=rotateReserve(book,id,8);
    const losses=prior.filter(g=>(g.away===id)===(g.result.home>g.result.away)).length;
    const team=club(book,id);
    book=validateBook({...book,teams:book.teams.map(t=>t!==team ? t : {...t,rows:t.rows.map((r,i)=>({
      ...r,captain:i===2,pos:(i+9-(n+2))%9,star:losses>0 && i===n+4 || losses===2 && i===0}))})});
    settings[side]={port:Number(game.host!==id),logo:(i*7+index)%stockLogos.length,player:club(book,id).player};
  }
  const venues=sides.map(side=>book.venues[game[side]]), owner=book.venues[game.venueTeam];
  settings.stadium=owner.stadium ?? (venues.find(v=>v.stadium).stadium);
  const {lineup}=makeLineup(book,book.games[index],settings);
  return saveSnapshot(book,book.games[index],lineup);
}

// Totals that could come from a game. Nobody threw a pitch for them.
function invent(lineup,index) {
  const shared={Version:lineup.version,GameID:(0x2000000000000+index).toString(16),TagSetID:lineup.tagSetId,StadiumID:lineup.stadium,
    "Innings Selected":9,"Loaded from HUD":0};
  const stats={}, hud={"Star Skills On":1,"Mercy On":0,"Away Score":0,"Home Score":0,Inning:1,"Half Inning":0,"Event Num":"0a","Batter Roster Loc":0};
  const pitcher=sides.map(side=>lineup[side].players.findIndex(p=>p.fieldingPosition===0));
  const box=sides.map(()=>Array.from({length:9},()=>{
    const ab=3+pick([2,5,3]);
    let hits=0;
    for (let i=0;i<ab;i++) hits+=random()<.31;
    const hr=hits && random()<.17 ? 1 : 0;
    return {ab,hits,hr,walks:pick([8,2,.5]),rbi:hr+(hits ? pick([6,3,1]) : 0)};
  }));
  const score=box.map(rows=>rows.reduce((n,r)=>n+r.rbi,0)+pick([6,3,1]));
  if (score[0]===score[1]) score[index%2]++;
  hud["Pitcher Roster Loc"]=pitcher[1];
  for (const [team,side] of sides.entries()) {
    const label=team ? "Home" : "Away", t=lineup[side];
    shared[label+" Player"]=t.player;
    shared[label+" Logo"]=stockLogos[t.logo];
    hud[label+" Port"]=t.port;
    t.players.forEach((p,i)=>{
      const row={Team:String(team),RosterID:i,CharID:p.character,Captain:Number(p.captain),Superstar:Number(p.superstar),
        "Batting Hand":p.battingHand,"Fielding Hand":p.fieldingHand}, b=box[team][i], on=i===pitcher[team];
      hud[label+" Roster "+i]={...row,"Fielding Position":positions[p.fieldingPosition]};
      stats[label+" Roster "+i]={...row,
        "Offensive Stats":{"At Bats":b.ab,Hits:b.hits,Homeruns:b.hr,RBI:b.rbi,"Walks (4 Balls)":b.walks},
        "Defensive Stats":{"Pitches Thrown":on ? 27 : 0,"Outs Pitched":on ? 27 : 0,Strikeouts:on ? pick([1,2,3,3,2,2,1,1]) : 0}};
    });
  }
  const events=Array.from({length:54},(_,i)=>{
    const half=Math.floor(i/3)%2;
    return {"Event Num":i,Pitch:{},Inning:1+Math.floor(i/6),"Half Inning":half,"Pitcher Roster Loc":pitcher[1-half],
      "Batter Roster Loc":i%9,"Away Score":i>=3 ? score[0] : 0,"Home Score":i>=6 ? score[1] : 0,RBI:0};
  });
  const start={...shared,...hud};
  return {start,hud:{...start,...events.at(-1),"Event Num":"53b"},report:{...shared,Netplay:1,"Quitter Team":"None","Innings Played":9,
    "Away Score":score[0],"Home Score":score[1],Events:events,"Character Game Stats":stats}};
}

function play(book,index,rehearsal=false) {
  book=prepare(book,index,rehearsal);
  const lineup=book.games[index].lineup, {start,hud,report}=invent(lineup,index);
  const pack={packSha256:"1".repeat(64),lineupSha256:"2".repeat(64)};
  book={...book,games:book.games.map((g,i)=>i===index ? {...g,pack} : g)};
  book=linkGame(book,book.games[index],start);
  return recordEvidence(book,book.games[index].id,{hud,report});
}

function swap(book,[a,i],[b,j]) {
  const at=(n,spot)=>({team:book.teams[n].league.teamId,player:book.teams[n].rows[spot].playerId});
  const left=at(a,i), right=at(b,j);
  return proposeTrade(book,[{from:left.team,to:right.team,playerId:left.player},{from:right.team,to:left.team,playerId:right.player}]);
}

let book=schedule(register());
for (let index=0;index<30;index++) {
  if (index===15) {
    book=swap(book,[0,1],[3,1]);
    book=executeTrade(book,book.proposals.at(-1).id);
    book=swap(book,[2,8],[4,7]);
    book=vetoTrade(book,book.proposals.at(-1).id);
  }
  book=play(book,index);
}
// Week 5 starts with a practice game, and a trade is still being talked about.
book=play(book,36,true);
book=swap(book,[1,6],[5,7]);
book=validateSnapshots(validateBook(book));
const target=process.argv[2] ?? new URL("../example/season.json",import.meta.url);
writeFileSync(target,JSON.stringify(book)+"\n");
console.log("Wrote the example season: "+book.games.filter(g=>g.result && !g.result.rehearsal).length+" invented results.");
