const gameId=value=>typeof value==="string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(value);
const integer=(value,min,max)=>Number.isInteger(value) && value>=min && value<=max;
const text=value=>typeof value==="string" && value.trim()!=="" && value.length<=64 && !/\p{Cc}/u.test(value);
const hand=value=>value==="Right" ? 0 : value==="Left" ? 1 : null;
const positions=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const parks=["Mario Stadium","Bowser Castle","Wario Palace","Yoshi Park","Peach Garden","DK Jungle"];

// Our Stream Helper fork blanks all nine fielding positions while Rio's map lags a pitching change.
function teamState(side,board,runs,ids,fielding) {
  if (!text(side.teamId) || !text(side.displayName) || !text(side.abbreviation) ||
      !text(side.player) || side.player!==board?.rioName || board.rioName_override ||
      !integer(side.port,0,5) || board.port!==(side.player==="CPU" ? 5 : side.port) ||
      !Array.isArray(side.players) || side.players.length!==9 ||
      !integer(board.rio_captainIndex,0,8) || !integer(runs,0,65535) ||
      !Array.isArray(board.batting_hands) || board.batting_hands.length!==9 ||
      !Array.isArray(board.fielding_hands) || board.fielding_hands.length!==9 ||
      Object.keys(board.character ?? {}).length!==9) return null;

  const players=[],seen=new Set();
  const hidden=fielding && Object.values(board.character).every(row=>row?.position==="");
  for (const [slot,p] of side.players.entries()) {
    const row=board.character[slot];
    if (!text(p?.playerId) || ids.has(p.playerId) || !text(p.displayName) ||
        typeof p.number!=="string" || !/^\d{0,3}$/.test(p.number) ||
        !integer(p.sourceCharId,0,53) || !text(p.character) || p.character!==row?.name ||
        typeof p.superstar!=="boolean" || p.superstar!==row.is_starred ||
        p.captain!==(board.rio_captainIndex===slot) ||
        hand(p.battingHand)===null || hand(p.battingHand)!==board.batting_hands[slot] ||
        hand(p.fieldingHand)===null || hand(p.fieldingHand)!==board.fielding_hands[slot] ||
        (!hidden && (!positions.includes(row.position) || seen.has(row.position)))) return null;
    seen.add(row.position);
    ids.add(p.playerId);
    players.push({teamId:side.teamId,playerId:p.playerId,displayName:p.displayName,number:p.number,
      character:p.character,sourceCharId:p.sourceCharId,slot,position:row.position,captain:p.captain,superstar:p.superstar});
  }
  return {teamId:side.teamId,abbreviation:side.abbreviation,displayName:side.displayName,
    player:side.player,score:runs,players,...(hidden ? {fieldHidden:true} : {})};
}

export function overlayState(lineup,score,liveId) {
  if (!gameId(liveId) || score?.game_id!==liveId || score.restored!==false ||
      score.game_over!==false || score.game_completed!==false ||
      lineup?.format!=="mssb-stock-lineup-v1" || lineup.confirmed!==true || lineup.version!=="2.3.0" ||
      !gameId(lineup.startGameId) || lineup.startGameId===liveId ||
      !lineup.home || !lineup.away || lineup.home.teamId===lineup.away.teamId ||
      lineup.home.player===lineup.away.player || (lineup.home.port===0)===(lineup.away.port===0) ||
      typeof lineup.rehearsal!=="boolean" || score.tag_set!==lineup.tagSetId ||
      (lineup.rehearsal ? lineup.tagSetId!==-1 : !integer(lineup.tagSetId,1,2147483647)) ||
      score.innings_selected!==9 || !parks.includes(lineup.stadium) ||
      score.stadium!==lineup.stadium.toLowerCase().replace(" ","_") ||
      !integer(score.home_team,1,2) || !integer(score.inning,1,255) ||
      !["Top","Bottom"].includes(score.half_inning) ||
      !integer(score.batter_roster_index,0,8) || !integer(score.pitcher_roster_index,0,8)) return null;

  const ids=new Set();
  const top=score.half_inning==="Top";
  const readSide=(side,index,fielding)=>teamState(side,score.player?.[index],
    index===1 ? score.score_left : score.score_right,ids,fielding);
  const home=readSide(lineup.home,score.home_team,top);
  const away=readSide(lineup.away,3-score.home_team,!top);
  if (!away || !home) return null;
  const batter=(top ? away : home).players[score.batter_roster_index];
  const defense=top ? home : away;
  const pitcher=defense.players[score.pitcher_roster_index];
  if ((!defense.fieldHidden && pitcher.position!=="P") || batter.character!==score.batter || pitcher.character!==score.pitcher) return null;
  return {liveId,inning:score.inning,half:score.half_inning,away,home,batter,pitcher};
}

export function watchOverlay(io,lineup,liveId,publish) {
  publish(null);
  if (!gameId(liveId) || liveId===lineup?.startGameId || typeof io!=="function") return ()=>{};
  const socket=io("http://127.0.0.1:5260",{transports:["websocket"],autoConnect:false,forceNew:true});
  let stopped=false,serial=0,pending=false,dirty=false,lastFrame="",changedAt=0;
  function clear() {
    serial++;
    pending=false;
    dirty=false;
    publish(null);
  }
  function request() {
    if (stopped || pending) return;
    if (!socket.connected) {
      // The client retries a lost connection. It does not retry when the server ends the session.
      if (!socket.active) socket.connect();
      return;
    }
    pending=true;
    const serialAtRequest=++serial;
    socket.timeout(4000).emit("v1.state.get",{key:"score.1"},(err,score)=>{
      if (stopped || serial!==serialAtRequest || !socket.connected) return;
      pending=false;
      if (err) return clear();
      if (dirty) {
        dirty=false;
        request();
        return;
      }
      const state=overlayState(lineup,score,liveId);
      if (!state) return publish(null);
      const frame=JSON.stringify([state,score.balls,score.strikes,score.outs]);
      if (frame!==lastFrame) {
        lastFrame=frame;
        changedAt=Date.now();
      }
      publish(Date.now()-changedAt<90000 ? state : null);
    });
  }
  function changed(msg) {
    const items=msg?.items===undefined ? [msg] : msg.items;
    const extra=msg?.augmented===undefined ? [] : msg.augmented;
    if (!Array.isArray(items) || !Array.isArray(extra)) return clear();
    const updates=items.concat(extra);
    if (updates.some(x=>typeof x?.key!=="string")) return clear();
    if (!updates.some(x=>x.key==="score" || x.key==="score.1" || x.key.startsWith("score.1."))) return;
    if (pending) dirty=true;
    else request();
  }
  socket.on("connect",request);
  socket.on("disconnect",clear);
  socket.on("connect_error",clear);
  for (const event of ["set","set_batch","unset","unset_batch"]) socket.on("v1.state."+event,changed);
  const timer=setInterval(request,3000);
  socket.connect();
  return ()=>{
    if (stopped) return;
    stopped=true;
    clearInterval(timer);
    socket.removeAllListeners();
    socket.disconnect();
    clear();
  };
}


// Rio writes the direct pitcher slot before updating the position map for the first pitch after a swap.
export function verifiedLabels(board,frame) {
  if (!board || !frame || frame.game!==board.liveId || typeof frame.event!=="string" || !/^\d{1,5}[ab]$/.test(frame.event) ||
      frame.inning!==board.inning || frame.half!==(board.half==="Top" ? 0 : 1) ||
      frame.batter!==board.batter.slot || !integer(frame.pitcher,0,8) || !integer(frame.diamond,0,8) ||
      frame.away!==board.away.score || frame.home!==board.home.score) return null;
  const fielding=frame.half===0 ? board.home : board.away;
  // A full map must name the same pitcher as Rio's map. A hidden map must name Rio's direct pitcher.
  const player=fielding.players[frame.pitcher];
  if (!player || board.pitcher.slot!==(fielding.fieldHidden ? frame.pitcher : frame.diamond)) return null;
  return {away:board.away,home:board.home,batter:board.batter,pitcher:{...player,position:"P"}};
}

export function watchVerified(io,lineup,liveId,publish,read=signal=>fetch("frame",{signal,cache:"no-store",redirect:"error"})) {
  let stopped=false,board=null,serial=0,next,active;
  const update=async()=>{
    if (stopped) return;
    const ticket=++serial;
    clearTimeout(next);
    active?.abort();
    if (!board) {publish(null);return;}
    const request=active=new AbortController();
    const timeout=setTimeout(()=>request.abort(),1500);
    try {
      const reply=await read(request.signal);
      const frame=reply.ok ? await reply.json() : null;
      if (ticket===serial && !stopped) publish(verifiedLabels(board,frame));
    } catch {
      if (ticket===serial && !stopped) publish(null);
    } finally {
      clearTimeout(timeout);
      if (ticket===serial && !stopped) next=setTimeout(update,200);
    }
  };
  const off=watchOverlay(io,lineup,liveId,state=>{
    if (board && state && (state.half!==board.half || state.inning!==board.inning ||
        state.batter.slot!==board.batter.slot || state.pitcher.slot!==board.pitcher.slot)) publish(null);
    board=state;
    update();
  });
  return ()=>{
    stopped=true;
    serial++;
    clearTimeout(next);
    active?.abort();
    off();
    publish(null);
  };
}
