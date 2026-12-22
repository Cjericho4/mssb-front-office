import {positions} from "../ui/rio-roster.mjs";
import {overlayState,verifiedLabels} from "../ui/season-overlay.mjs";

function team(side) {
  const rows=side.players;
  return {
    rioName:side.player,port:side.port,rio_captainIndex:rows.findIndex(p=>p.captain),
    batting_hands:rows.map(p=>Number(p.battingHand==="Left")),
    fielding_hands:rows.map(p=>Number(p.fieldingHand==="Left")),
    character:rows.map(p=>({name:p.character,is_starred:p.superstar,position:positions[p.fieldingPosition]}))
  };
}

export function previewAtBat(lineup,playerId) {
  const {away,home}=lineup;
  const top=away.players.some(p=>p.playerId===playerId);
  const batting=top?away:home,defense=top?home:away;
  const batter=batting.players.findIndex(p=>p.playerId===playerId);
  if(batter<0)return null;
  const pitcher=defense.players.findIndex(p=>p.fieldingPosition===0);
  const game=lineup.startGameId==="abc"?"def":"abc";
  const score={
    game_id:game,restored:false,game_over:false,game_completed:false,tag_set:lineup.tagSetId,
    innings_selected:9,stadium:lineup.stadium.toLowerCase().replace(" ","_"),
    home_team:1,inning:6,half_inning:top?"Top":"Bottom",player:{1:team(home),2:team(away)},
    score_left:2,score_right:3,batter_roster_index:batter,pitcher_roster_index:pitcher,
    batter:batting.players[batter].character,pitcher:defense.players[pitcher].character
  };
  const board=overlayState(lineup,score,game);
  const frame={game,event:"51a",inning:6,half:top?0:1,batter,pitcher,diamond:pitcher,away:3,home:2};
  const labels=verifiedLabels(board,frame);
  return labels && {...labels,top};
}
