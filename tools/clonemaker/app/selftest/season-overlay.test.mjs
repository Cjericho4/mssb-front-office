import test from "node:test";
import assert from "node:assert/strict";
import {stockCharacters} from "../ui/stock-results.mjs";
import {overlayState,watchVerified,verifiedLabels} from "../ui/season-overlay.mjs";

// PRSH 535b3e2 tests/data/hud/game1_start.json, projected through provider.py and apply.py.
// The account names, permanent IDs, uniform numbers and club labels here are synthetic.
function fixture() {
  const liveId="4077258482";
  const lineup={format:"mssb-stock-lineup-v1",confirmed:true,version:"2.3.0",startGameId:"bcde1234",
    rehearsal:false,tagSetId:198,stadium:"Peach Garden"};
  const score={game_id:liveId,restored:false,game_over:false,game_completed:false,
    home_team:2,score_left:0,score_right:0,inning:1,half_inning:"Top",innings_selected:9,
    tag_set:198,stadium:"peach_garden",outs:0,balls:0,strikes:0,batter:"King Boo",pitcher:"Peach",
    batter_roster_index:5,pitcher_roster_index:6,player:{}};
  const side=(key,port,abbr,source,bat,arm,captain,positions)=>{
    const names=source.map(n=>stockCharacters[n]);
    const hand=bit=>bit ? "Left" : "Right";
    lineup[key]={teamId:abbr,abbreviation:abbr,displayName:abbr+" Club",player:abbr,port,
      players:source.map((sourceCharId,i)=>({
        sourceCharId,character:names[i],playerId:abbr+i,displayName:"Player "+i,number:"0"+i,
        battingHand:hand(bat[i]),fieldingHand:hand(arm[i]),captain:i===captain,superstar:false
      }))};
    score.player[port+1]={rioName:abbr,port,rio_captainIndex:captain,batting_hands:bat,fielding_hands:arm,
      character:Object.fromEntries(names.map((name,i)=>[i,{name,position:positions[i],is_starred:false}]))};
  };
  side("away",0,"PIN",[49,9,52,28,14,37,38,26,6],[0,1,0,0,1,1,1,0,1],[0,0,1,0,1,0,1,1,0],1,
    ["RF","2B","1B","CF","3B","P","C","LF","SS"]);
  side("home",1,"HBR",[32,2,33,11,17,10,4,1,0],[0,1,1,1,0,1,0,1,0],[0,0,0,1,0,0,0,0,0],4,
    ["C","2B","3B","1B","SS","LF","P","CF","RF"]);
  return {lineup,score,liveId};
}

test("official opening frame uses roster indices even when the board reverses its sides",()=>{
  const {lineup,score,liveId}=fixture();
  const expected=overlayState(lineup,score,liveId);
  assert.equal(expected.batter.playerId,"PIN5");
  assert.equal(expected.pitcher.playerId,"HBR6");
  assert.equal(expected.away.players[1].captain,true);
  assert.equal(expected.batter.number,"05");
  const [a,b]=[score.player[1],score.player[2]];
  score.player={1:b,2:a};
  score.home_team=1;
  assert.deepEqual(overlayState(lineup,score,liveId),expected);
  Object.assign(score,{half_inning:"Bottom",batter:"DK",pitcher:"King Boo",
    batter_roster_index:1,pitcher_roster_index:5,score_left:3,score_right:2});
  const frame=overlayState(lineup,score,liveId);
  assert.equal(frame.batter.playerId,"HBR1");
  assert.equal(frame.pitcher.playerId,"PIN5");
  assert.equal(frame.home.score,3);
  assert.equal(frame.away.score,2);
});

test("labels follow a Quick Match of Rio 2.3.2, and no other start of that version",()=>{
  const {lineup,score,liveId}=fixture();
  assert.equal(overlayState({...lineup,version:"2.3.2"},score,liveId),null);
  assert.equal(overlayState({...lineup,version:"2.3.2",startMethod:"menu"},score,liveId),null);
  assert.equal(overlayState({...lineup,version:"2.3.2",startMethod:"rosters"},score,liveId).batter.playerId,"PIN5");
});

test("same-name duplicates keep slot identity through a pitcher change",()=>{
  const {lineup,score,liveId}=fixture();
  const copy=(side,n,i,j)=>{
    const p=lineup[side].players[i], q=lineup[side].players[j];
    Object.assign(q,{character:p.character,sourceCharId:p.sourceCharId,displayName:p.displayName});
    score.player[n].character[j].name=p.character;
  };
  copy("home",2,6,1);
  copy("away",1,5,0);
  copy("away",1,5,2);
  const first=overlayState(lineup,score,liveId);
  assert.equal(first.batter.playerId,"PIN5");
  assert.equal(first.pitcher.playerId,"HBR6");
  score.batter_roster_index=2;
  score.pitcher_roster_index=1;
  assert.equal(overlayState(lineup,score,liveId),null);
  score.player[2].character[6].position="2B";
  score.player[2].character[1].position="P";
  const next=overlayState(lineup,score,liveId);
  assert.equal(next.pitcher.playerId,"HBR1");
  assert.equal(next.batter.playerId,"PIN2");
  assert.equal(next.home.players[6].position,"2B");
  assert.equal(next.batter.number,"02");
});

test("missing, stale or ambiguous board data clears the display",()=>{
  for (const change of [
    f=>f.liveId=undefined, f=>f.liveId="4077258483", f=>f.score.game_id=4077258482,
    f=>f.lineup.startGameId=f.liveId, f=>f.lineup.confirmed=false, f=>f.score.restored=true,
    f=>f.score.game_completed=true, f=>f.score.game_over=true,f=>f.score.home_team=3,
    f=>f.score.half_inning="top",f=>f.score.tag_set=199,f=>f.score.innings_selected=7,
    f=>f.score.stadium="mario_stadium",f=>f.score.player[1].rioName="HBR",
    f=>f.score.player[2].port=2, f=>f.score.player[1].rioName_override="Override",
    f=>f.score.player[1].rio_captainIndex=0, f=>delete f.score.player[2].character[3],
    f=>f.score.player[2].character[4].name="Boo", f=>f.score.player[1].character[8].is_starred=true,
    f=>f.score.player[2].batting_hands[0]=1, f=>f.score.player[2].fielding_hands[2]=1,
    f=>f.score.batter_roster_index=-1, f=>f.score.pitcher_roster_index=null,
    f=>f.score.batter="DK", f=>f.score.pitcher="Luigi",
    f=>f.lineup.away.players[2].playerId="HBR3", f=>f.lineup.away.players[4].number=4
  ]) {
    const f=fixture();
    change(f);
    assert.equal(overlayState(f.lineup,f.score,f.liveId),null,String(change));
  }
});

const flush=()=>new Promise(done=>setImmediate(done));

test("the combined local feed clears failures and recovers without retaining an old runner",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:1000});
  const {lineup,score,frame}=loadedBoard(true,false,false);
  const ok={ok:true,json:async()=>({...frame,score})};
  let reply=ok,current;
  const stop=watchVerified(lineup,frame.game,s=>current=s,async()=>{
    if(reply instanceof Error) throw reply;
    return reply;
  });
  const advance=async ms=>{t.mock.timers.tick(ms);await flush();};
  try {
    await flush();
    assert.equal(current.runners[2].slot,0);
    for (const bad of [{ok:false},new Error("offline"),{ok:true,json:async()=>null},
                       {ok:true,json:async()=>frame},{ok:true,json:async()=>({...frame,score:{}})}]) {
      reply=bad;await advance(200);
      assert.equal(current,null);
      reply=ok;await advance(200);
      assert.equal(current.runners[2].slot,0);
    }
    await advance(90000);
    assert.equal(current,null);
    frame.event="55a";
    await advance(200);
    assert.equal(current.runners[0].slot,2);
  } finally {stop();}
  assert.equal(current,null);
});

test("one read at a time, timeout, reconnect and no late labels after stop",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {lineup,score,frame}=loadedBoard(false,true,true);
  let current;
  const reads=[];
  const stop=watchVerified(lineup,frame.game,x=>current=x,signal=>new Promise((resolve,reject)=>{
    signal.addEventListener("abort",()=>reject(new Error("cancelled")));
    reads.push(()=>resolve({ok:true,json:async()=>({...frame,score})}));
  }));
  reads.shift()();await flush();
  assert.ok(current);
  t.mock.timers.tick(200);
  t.mock.timers.tick(1200);
  assert.equal(reads.length,1);
  t.mock.timers.tick(300);await flush();
  assert.equal(current,null);
  t.mock.timers.tick(200);
  reads[1]();await flush();
  assert.ok(current);
  t.mock.timers.tick(200);
  reads[2]();stop();await flush();
  assert.equal(current,null);
  t.mock.timers.tick(3000);
  assert.equal(reads.length,3);
});

test("the first event after a swap uses Rio's direct pitcher even when both copies have the same name",()=>{
  const {lineup,score,liveId}=fixture();
  const {character,sourceCharId}=lineup.home.players[6];
  Object.assign(lineup.home.players[1],{character,sourceCharId});
  score.player[2].character[1].name=character;
  const board=overlayState(lineup,score,liveId);
  const frame={game:liveId,event:"47a",inning:1,half:0,batter:5,pitcher:1,diamond:6,away:0,home:0};
  const labels=verifiedLabels(board,frame);
  assert.equal(board.pitcher.playerId,"HBR6");
  assert.equal(labels.pitcher.playerId,"HBR1");
  assert.equal(labels.pitcher.number,"01");
  assert.equal(labels.pitcher.position,"P");
  assert.equal(labels.batter.playerId,"PIN5");
  assert.equal(board.home.players[1].position,"2B");
  for (const wrong of [{game:"af"},{event:"0"},{inning:2},{half:1},{batter:0},{pitcher:9},
    {pitcher:-1},{pitcher:"1"},{diamond:1},{away:1},{home:3}]) {
    assert.equal(verifiedLabels(board,{...frame,...wrong}),null,JSON.stringify(wrong));
  }
  assert.equal(verifiedLabels(null,frame),null);
  assert.equal(verifiedLabels(board,null),null);
  Object.assign(score,{half_inning:"Bottom",batter:character,pitcher:"King Boo",
    batter_roster_index:1,pitcher_roster_index:5,score_left:3,score_right:2});
  const bottom=verifiedLabels(overlayState(lineup,score,liveId),
    {game:liveId,event:"72a",inning:1,half:1,batter:1,pitcher:8,diamond:5,away:3,home:2});
  assert.equal(bottom.pitcher.playerId,"PIN8");
  assert.equal(bottom.batter.playerId,"HBR1");
});

// Stream Helper with fix/pitcher-after-swap seats the new pitcher itself while Rio's own map is one update late.
test("a board that already has the new pitcher keeps its labels while Rio's map is late",()=>{
  const {lineup,score,liveId}=fixture();
  const p=lineup.home.players,rows=score.player[2].character,old=score.pitcher_roster_index,slot=old===1 ? 2 : 1;
  [rows[slot].position,rows[old].position]=["P",rows[slot].position];
  score.pitcher_roster_index=slot;
  score.pitcher=p[slot].character;
  const board=overlayState(lineup,score,liveId);
  assert.equal(board?.pitcher.playerId,p[slot].playerId);
  const frame={game:liveId,event:"24a",inning:board.inning,half:0,batter:board.batter.slot,pitcher:slot,diamond:old,
    away:board.away.score,home:board.home.score};
  assert.equal(verifiedLabels(board,frame)?.pitcher.playerId,p[slot].playerId);
  assert.equal(verifiedLabels(board,{...frame,diamond:slot})?.pitcher.playerId,p[slot].playerId);
  const third=[0,3,4,5].find(i=>i!==slot && i!==old);
  assert.equal(verifiedLabels(board,{...frame,pitcher:old}),null);
  assert.equal(verifiedLabels(board,{...frame,pitcher:third,diamond:old}),null);
});

// Our Stream Helper fork reports Rio's direct slot and blanks the fielding side until the map agrees.
test("a hidden field map keeps the direct pitcher on both halves and with two identical players",()=>{
  for (const half of [0,1]) for (const same of [false,true]) {
    const {lineup,score,liveId}=fixture();
    const [key,n,slot,old,batter]=half===0 ? ["home",2,1,6,5] : ["away",1,8,5,1];
    if (half===1) Object.assign(score,{half_inning:"Bottom",batter:"DK",batter_roster_index:1,score_left:0,score_right:0});
    const p=lineup[key].players,rows=score.player[n].character;
    if (same) {
      Object.assign(p[slot],{character:p[old].character,sourceCharId:p[old].sourceCharId});
      rows[slot].name=p[old].character;
    }
    for (const row of Object.values(rows)) row.position="";
    score.pitcher_roster_index=slot;
    score.pitcher=p[slot].character;
    const board=overlayState(lineup,score,liveId);
    assert.equal(board?.pitcher.playerId,p[slot].playerId);
    assert.equal(board.batter.slot,batter);
    const frame={game:liveId,event:"52a",inning:1,half,batter,pitcher:slot,diamond:old,away:0,home:0};
    assert.equal(verifiedLabels(board,frame).pitcher.playerId,p[slot].playerId);
    assert.equal(verifiedLabels(board,frame).pitcher.position,"P");
    for (const wrong of [{pitcher:old},{pitcher:old,diamond:slot},{event:"52"},{batter:batter+1},{game:"af"}])
      assert.equal(verifiedLabels(board,{...frame,...wrong}),null,JSON.stringify(wrong));
    rows[old].position="P";
    assert.equal(overlayState(lineup,score,liveId),null,"partial map");
    rows[old].position="";
    for (const row of Object.values(score.player[3-n].character)) row.position="";
    assert.equal(overlayState(lineup,score,liveId),null,"batting side without positions");
  }
});

test("official 2.1 compares exact decimal IDs and keeps No Game Mode separate from scheduled play",()=>{
  const {lineup,score}=fixture();
  const liveId="500f0f64e0b76";
  score.live_following=true;
  score.game_id="1408409808014198";
  assert.ok(overlayState(lineup,score,liveId));
  assert.equal(overlayState(lineup,score,"500f0f64e0b77"),null);
  score.tag_set=null;
  assert.equal(overlayState(lineup,score,liveId),null);
  Object.assign(lineup,{rehearsal:true,tagSetId:-1});
  assert.ok(overlayState(lineup,score,liveId));
  for (const wrong of [{game_id:liveId},{game_id:1408409808014198},{tag_set:undefined},{tag_set:0},
    {tag_set:-1},{live_following:false},{game_over:true},{restored:true}]) {
    assert.equal(overlayState(lineup,{...score,...wrong},liveId),null);
  }
  score.game_id="16";
  assert.ok(overlayState(lineup,score,"10"));
  assert.equal(overlayState(lineup,score,"16"),null);
  delete score.live_following;
  score.tag_set=-1;
  assert.equal(overlayState(lineup,score,"10"),null);
  assert.ok(overlayState(lineup,score,"16"));
});

function loadedBoard(bottom,swapped,indexed) {
  const {lineup,score,liveId}=fixture();
  for (const [side,index] of [["away",1],["home",2]]) {
    for (let i=0;i<3;i++) {
      Object.assign(lineup[side].players[i],{sourceCharId:2,character:"DK"});
      score.player[index].character[i].name="DK";
    }
  }
  if (bottom) Object.assign(score,{half_inning:"Bottom",batter:lineup.home.players[3].character,
    batter_roster_index:3,pitcher:lineup.away.players[5].character,pitcher_roster_index:5});
  if (swapped) {
    score.player={1:score.player[2],2:score.player[1]};
    score.home_team=1;
  }
  const frame={game:liveId,event:"54a",inning:1,half:+bottom,batter:score.batter_roster_index,
    pitcher:score.pitcher_roster_index,diamond:score.pitcher_roster_index,away:0,home:0,runners:[2,1,0]};
  for (const n of [1,2,3]) {
    score["cbRioRunnerOn"+n]=true;
    score["runner"+n+"Name"]="DK";
    if (indexed) score["runner"+n+"_roster_index"]=3-n;
  }
  return {lineup,score,frame,labels:()=>verifiedLabels(overlayState(lineup,score,liveId),frame)};
}

test("runner identities follow the batting club on either board orientation with and without helper indices",()=>{
  for(const bottom of [false,true]) for(const swapped of [false,true]) for(const indexed of [false,true]){
    const {labels,frame,score,lineup}=loadedBoard(bottom,swapped,indexed);
    const batting=bottom ? lineup.home : lineup.away;
    assert.deepEqual(labels().runners.map(p=>p.playerId),[2,1,0].map(i=>batting.players[i].playerId));
    [batting.players[2],batting.players[1]]=[batting.players[1],batting.players[2]];
    // Roster positions carry the hands and captain flag in the matched scoreboard.
    const side=score.player[bottom ? score.home_team : 3-score.home_team];
    for(const k of ["fielding_hands","batting_hands"]) [side[k][1],side[k][2]]=[side[k][2],side[k][1]];
    side.rio_captainIndex=batting.players.findIndex(p=>p.captain);
    assert.deepEqual(labels().runners.map(p=>p.playerId),[2,1,0].map(i=>batting.players[i].playerId));
    frame.runners=[-1,2,1];
    assert.equal(labels().runners,null);
    Object.assign(score,{cbRioRunnerOn1:false,runner1Name:""});
    if(indexed) Object.assign(score,{runner1_roster_index:-1,runner2_roster_index:2,runner3_roster_index:1});
    assert.deepEqual(labels().runners.map(p=>p?.playerId),[undefined,batting.players[2].playerId,batting.players[1].playerId]);
    for(const n of [2,3]) {
      score["cbRioRunnerOn"+n]=false;
      score["runner"+n+"Name"]="";
      if(indexed) score["runner"+n+"_roster_index"]=-1;
    }
    frame.runners=[-1,-1,-1];
    assert.deepEqual(labels().runners,[null,null,null]);
  }
});

test("missing, duplicate or conflicting runner evidence hides runners without inventing a label",()=>{
  const {score,frame,labels}=loadedBoard(true,false,true);
  for (const runners of [null,undefined,[],[0,1],[2,1,1],[2,1,3],[2,1,-1],[2,1,9],[2,1,"0"],[2,1,false],[1,2,0]]) {
    frame.runners=runners;
    assert.equal(labels().runners,null);
    assert.ok(labels().batter);
  }
  frame.runners=[2,1,0];
  for (const invalid of [undefined,null,0.5,false,-1,1,9]) {
    score.runner3_roster_index=invalid;
    assert.equal(labels().runners,null);
  }
  score.runner3_roster_index=0;
  score.runner3Name="Boo";
  assert.equal(labels().runners,null);
  score.runner3Name="DK";
  delete score.runner1_roster_index;
  assert.equal(labels().runners,null);
  frame.game="ff";
  assert.equal(labels(),null);
});
