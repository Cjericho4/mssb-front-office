import {positions} from "../ui/rio-roster.mjs";
import {rosterPack,stockLogos} from "../ui/stock-results.mjs";
import {startingHud} from "../ui/stock-hud.mjs";
import {encodeRio,sha256} from "../ui/sha256.mjs";
import {setHands} from "../ui/league-book.mjs";
import {sampleSeason,makeLineup,changePlayer,saveSnapshot} from "../ui/season-match.mjs";

// The field names and values of a 0a frame come from recorded Rio 2.3.0 Fast Reset games.
function freshStats(pitcher) {
  const zero=keys=>Object.fromEntries(keys.map(k=>[k,0]));
  return {"Offensive Stats":zero(["At Bats","Hits","Singles","Doubles","Triples","Homeruns","Successful Bunts","Sac Flys",
      "Strikeouts","Walks (4 Balls)","Walks (Hit)","RBI","Bases Stolen","Star Hits"]),
    "Defensive Stats":{...zero(["Batters Faced","Runs Allowed","Earned Runs","Batters Walked","Batters Hit","Hits Allowed",
      "HRs Allowed","Pitches Thrown","Strikeouts","Star Pitches Thrown","Big Plays","Outs Pitched"]),
      Stamina:10,"Was Pitcher":Number(pitcher),"Batters Per Position":[],"Batter Outs Per Position":[],"Outs Per Position":[]}};
}

/** sameHands gives the two DKs of the home club the same hands. version is the one of the private test build. */
export function fixture({cpu=false,rosters=false,menu=rosters,rehearsal=cpu,mercy=false,sameHands=false,version}={}) {
  let book=sampleSeason();
  const game=book.games[0];
  if (sameHands) book=setHands(book,book.teams[1].rows[4].playerId,0,0);
  book=changePlayer(book,game.away,4,{captain:true});
  const {lineup}=makeLineup(book,game,{stadium:book.venues[game.venueTeam].stadium,starSkills:true,mercy,
    rehearsal,tagSetId:rehearsal?-1:71,...(menu?{startMethod:rosters?"rosters":"menu"}:{}),...(version?{version}:{}),
    home:{logo:0,player:cpu?"CPU":"Harbor",port:cpu?5:1},away:{logo:32,player:"Summit",port:0}});
  book=saveSnapshot(book,game,lineup);
  const pack=rosters ? rosterPack(lineup) : {packSha256:"a".repeat(64),...(menu ? {lineupSha256:"b".repeat(64)} : {hudSha256:sha256(encodeRio(startingHud(lineup)))})};
  book.games[0].pack=pack;
  const matchup={format:"mssb-stock-matchup-v1",lineup,...pack};
  const common={GameID:"46bdc3ebb41bf",Version:lineup.version,TagSetID:lineup.tagSetId,StadiumID:lineup.stadium,
    "Loaded from HUD":Number(!menu),"Innings Selected":9,"Away Score":3,"Home Score":1};
  const stats={},rows={};
  for (const [index,label] of ["Away","Home"].entries()) {
    const side=lineup[label.toLowerCase()];
    common[label+" Logo"]=stockLogos[side.logo];
    common[label+" Player"]=side.player;
    rows[label+" Port"]=side.port;
    for (const [i,p] of side.players.entries()) {
      const key=label+" Roster "+i, pitcher=p.fieldingPosition===0;
      const row={Team:String(index),RosterID:i,CharID:p.character,Superstar:Number(p.superstar),Captain:Number(p.captain),
        "Batting Hand":p.battingHand,"Fielding Hand":p.fieldingHand};
      rows[key]={...row,"Fielding Position":positions[p.fieldingPosition]};
      stats[key]={...row,"Offensive Stats":{"At Bats":4,Hits:i%3,Homeruns:0,RBI:0,"Walks (4 Balls)":0},
        "Defensive Stats":{"Pitches Thrown":pitcher?27-index:0,"Outs Pitched":pitcher?27:0,Strikeouts:0}};
    }
  }
  const Events=Array.from({length:54},(_,i)=>{
    const half=Math.floor(i/3)%2;
    return {"Event Num":i,Inning:1+Math.floor(i/6),"Half Inning":half,
      "Pitcher Roster Loc":lineup[half?"away":"home"].players.findIndex(p=>p.fieldingPosition===0),
      "Batter Roster Loc":i%9,"Away Score":i?3:0,"Home Score":i?1:0,RBI:0,...(i===1?{}:{Pitch:{}})};
  });
  const report={...common,Netplay:Number(!cpu),"Quitter Team":"None","Innings Played":9,"Character Game Stats":stats,Events};
  const hud={...common,...rows,...Events.at(-1),"Event Num":"53b","Star Skills On":1,"Mercy On":Number(mercy),
    Balls:0,Strikes:2,Outs:2,"Num Outs During Play":1};
  const opening={...hud,...Events[0],"Event Num":"0a",Balls:0,Strikes:0,Outs:0,"Num Outs During Play":255,"Star Chance":0,
    "Chemistry Links on Base":0,"Away Hits":0,"Home Hits":0,"Away Stars":0,"Home Stars":0,
    "Away Inning Scores":[0],"Home Inning Scores":[0]};
  for (const key of Object.keys(stats)) opening[key]={...rows[key],...freshStats(rows[key]["Fielding Position"]==="P")};
  return {book,matchup,opening,hud,report};
}
