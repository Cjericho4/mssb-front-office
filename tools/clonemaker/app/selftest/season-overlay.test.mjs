import test from "node:test";
import assert from "node:assert/strict";
import {stockCharacters} from "../ui/stock-results.mjs";
import {overlayState,watchOverlay,verifiedLabels} from "../ui/season-overlay.mjs";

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

function mock() {
  const handlers=new Map(),requests=[];
  const socket={
    on:(name,fn)=>handlers.set(name,fn),
    connect(){this.connected=true; handlers.get("connect")();},
    disconnect(){this.connected=false; handlers.get("disconnect")?.();},
    removeAllListeners:()=>handlers.clear(),
    timeout(ms){assert.equal(ms,4000);return this;},
    emit(event,data,callback) {
      assert.equal(event,"v1.state.get");
      assert.deepEqual(data,{key:"score.1"});
      requests.push(callback);
    }
  };
  const io=(url,options)=>{
    assert.equal(url,"http://127.0.0.1:5260");
    assert.deepEqual(options.transports,["websocket"]);
    return socket;
  };
  return {io,socket,requests,handlers};
}

test("read-only watcher rejects stale acknowledgements and clears on timeout, disconnect and cleanup",()=>{
  const {lineup,score,liveId}=fixture();
  const {io,socket,requests,handlers}=mock(),frames=[];
  const stop=watchOverlay(io,lineup,liveId,s=>frames.push(s));
  try {
    assert.deepEqual(frames,[null]);
    requests.shift()(null,score);
    assert.equal(frames.at(-1).batter.slot,5);
    handlers.get("v1.state.set")({key:"score.2"});
    assert.equal(requests.length,0);
    handlers.get("v1.state.set_batch")({items:[],augmented:[{key:"score.1.player.1"}]});
    handlers.get("v1.state.unset_batch")({items:[{key:"score.1.game_id"}]});
    requests.shift()(null,score);
    assert.equal(frames.length,2);
    requests.shift()(new Error("timed out"));
    assert.equal(frames.at(-1),null);
    handlers.get("v1.state.unset")({key:"score.1"});
    socket.disconnect();
    socket.connect();
    requests.shift()(null,score);
    assert.equal(frames.at(-1),null);
    requests.shift()(null,score);
    assert.equal(frames.at(-1).pitcher.slot,6);
    handlers.get("v1.state.set")({key:"score.1"});
    stop();
    requests.shift()(null,score);
    assert.equal(frames.at(-1),null);
    assert.equal(handlers.size,0);
    assert.equal(socket.connected,false);
  } finally { stop(); }
});

test("a silent feed expires even when Socket.IO keeps acknowledging the same board",t=>{
  t.mock.timers.enable({apis:["Date","setInterval"],now:1000});
  const {lineup,score,liveId}=fixture();
  const {io,requests}=mock();
  let current;
  const stop=watchOverlay(io,lineup,liveId,s=>current=s);
  try {
    requests.shift()(null,score);
    assert.equal(current.liveId,liveId);
    t.mock.timers.tick(90000);
    requests.shift()(null,score);
    assert.equal(current,null);
    t.mock.timers.tick(3000);
    requests.shift()(null,{...score,balls:1});
    assert.equal(current.liveId,liveId);
  } finally {stop();}
});

// Socket.IO does not reconnect by itself after the server ends the session. It sets active to false.
test("the overlay reconnects at its own pace after the server ends the session",t=>{
  t.mock.timers.enable({apis:["Date","setInterval"],now:1000});
  const {lineup,score,liveId}=fixture();
  const {io,socket,requests}=mock();
  let current,calls=0;
  const stop=watchOverlay(io,lineup,liveId,s=>current=s);
  try {
    requests.shift()(null,score);
    const connect=socket.connect;
    socket.connect=()=>{calls++;connect.call(socket);};
    for (const active of [true,false]) {
      socket.disconnect();
      socket.active=active;
      assert.equal(current,null);
      assert.equal(calls,0);
      t.mock.timers.tick(3000);
      assert.equal(calls,active ? 0 : 1);
      if (active) {connect.call(socket);requests.shift()(null,score);assert.equal(current.liveId,liveId);}
    }
    requests.shift()(null,score);
    assert.equal(current.liveId,liveId);
    stop();
    t.mock.timers.tick(9000);
    assert.equal(calls,1);
  } finally {stop();}
});

test("malformed state broadcasts clear the board and invalidate outstanding acknowledgements",()=>{
  const {lineup,score,liveId}=fixture();
  const {io,handlers,requests}=mock();
  let current;
  const stop=watchOverlay(io,lineup,liveId,s=>current=s);
  try {
    requests.shift()(null,score);
    for (const bad of [null,{items:null},{items:{}},{items:[null]},{items:[{key:1}]},{items:[],augmented:{}}]) {
      handlers.get("v1.state.set")({key:"score.1"});
      handlers.get("v1.state.set_batch")(bad);
      assert.equal(current,null);
      requests.shift()(null,score);
      assert.equal(current,null);
    }
  } finally {stop();}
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
