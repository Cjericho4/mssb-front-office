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

// Official Stream Helper publishes names and occupancy. The fork also publishes all three slots.
function baseState(score) {
  const bases=[1,2,3];
  const indexed=bases.some(n=>Object.hasOwn(score,`runner${n}_roster_index`));
  const result=[];
  for (const n of bases) {
    const occupied=score[`cbRioRunnerOn${n}`],name=score[`runner${n}Name`];
    const slot=indexed ? score[`runner${n}_roster_index`] : null;
    if (typeof occupied!=="boolean" || (occupied ? !text(name) : name!=="") ||
        (indexed && (occupied ? !integer(slot,0,8) : slot!==-1))) return null;
    result.push(occupied ? {name,slot} : null);
  }
  return result;
}

function verifiedRunners(board,slots) {
  if (!board.bases || !Array.isArray(slots) || slots.length!==3) return null;
  const batting=board.half==="Top" ? board.away : board.home;
  const used=new Set([board.batter.slot]),runners=[];
  for (const [i,base] of board.bases.entries()) {
    const slot=slots[i];
    if (!base) {
      if (slot!==-1) return null;
      runners.push(null);
      continue;
    }
    if (!integer(slot,0,8) || used.has(slot) || (base.slot!==null && base.slot!==slot)) return null;
    const player=batting.players[slot];
    if (player.character!==base.name) return null;
    used.add(slot);
    runners.push(player);
  }
  return runners;
}

// PRSH 2.1 live boards use pyrio's decimal game ID and null for No Game Mode.
// Select one wire format so an all-digit hex ID cannot match another game's decimal ID.
function sameGame(score,liveId,tag) {
  if (Object.hasOwn(score,"live_following")) {
    return score.live_following===true && score.game_id===BigInt("0x"+liveId).toString() &&
      score.tag_set===(tag===-1 ? null : tag);
  }
  return score.game_id===liveId && score.tag_set===tag;
}

export function overlayState(lineup,score,liveId) {
  if (!gameId(liveId) || score?.restored!==false ||
      score.game_over!==false || score.game_completed!==false ||
      lineup?.format!=="mssb-stock-lineup-v1" || lineup.confirmed!==true ||
      !(lineup.version==="2.3.0" || lineup.startMethod==="rosters" && lineup.version==="2.3.2") ||
      !gameId(lineup.startGameId) || lineup.startGameId===liveId ||
      !lineup.home || !lineup.away || lineup.home.teamId===lineup.away.teamId ||
      lineup.home.player===lineup.away.player || (lineup.home.port===0)===(lineup.away.port===0) ||
      typeof lineup.rehearsal!=="boolean" || !sameGame(score,liveId,lineup.tagSetId) ||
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
  return {liveId,inning:score.inning,half:score.half_inning,away,home,batter,pitcher,bases:baseState(score)};
}

// Rio writes the direct pitcher slot before updating the position map for the first pitch after a swap.
export function verifiedLabels(board,frame) {
  if (!board || !frame || frame.game!==board.liveId || typeof frame.event!=="string" || !/^\d{1,5}[ab]$/.test(frame.event) ||
      frame.inning!==board.inning || frame.half!==(board.half==="Top" ? 0 : 1) ||
      frame.batter!==board.batter.slot || !integer(frame.pitcher,0,8) || !integer(frame.diamond,0,8) ||
      frame.away!==board.away.score || frame.home!==board.home.score) return null;
  const fielding=frame.half===0 ? board.home : board.away;
  // The board names Rio's direct pitcher, or with released versions of Stream Helper the one in Rio's late map.
  // A hidden map must name the direct pitcher. The label always shows the direct one.
  const player=fielding.players[frame.pitcher];
  if (!player || (board.pitcher.slot!==frame.pitcher &&
      (fielding.fieldHidden || board.pitcher.slot!==frame.diamond))) return null;
  return {away:board.away,home:board.home,batter:board.batter,pitcher:{...player,position:"P"},
    runners:verifiedRunners(board,frame.runners)};
}

export function watchVerified(lineup,liveId,publish,read=signal=>fetch("frame",{signal,cache:"no-store",redirect:"error"})) {
  let stopped=false,next,active,lastFrame="",changedAt=0;
  publish(null);
  const update=async()=>{
    if (stopped) return;
    const request=active=new AbortController();
    const timeout=setTimeout(()=>request.abort(),1500);
    try {
      const reply=await read(request.signal);
      const frame=reply.ok ? await reply.json() : null;
      if (stopped || request.signal.aborted) return;
      const score=frame?.score;
      const board=overlayState(lineup,score,liveId);
      const labels=verifiedLabels(board,frame);
      if (!labels) {publish(null);return;}
      const signature=JSON.stringify([board,frame.event,frame.runners,score.balls,score.strikes,score.outs]);
      if (signature!==lastFrame) {
        lastFrame=signature;
        changedAt=Date.now();
      }
      publish(Date.now()-changedAt<90000 ? labels : null);
    } catch {
      if (!stopped) publish(null);
    } finally {
      clearTimeout(timeout);
      if (!stopped) next=setTimeout(update,200);
    }
  };
  update();
  return ()=>{
    stopped=true;
    clearTimeout(next);
    active?.abort();
    publish(null);
  };
}
