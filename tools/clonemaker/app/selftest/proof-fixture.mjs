import {positions} from "../ui/rio-roster.mjs";
import {stockLogos} from "../ui/stock-results.mjs";
import {sampleSeason,makeLineup,changePlayer,saveSnapshot} from "../ui/season-match.mjs";

export function fixture({cpu=false,menu=false,rehearsal=cpu}={}) {
  let book=sampleSeason();
  const game=book.games[0];
  book=changePlayer(book,game.away,4,{captain:true});
  const {lineup}=makeLineup(book,game,{stadium:book.venues[game.venueTeam].stadium,starSkills:true,mercy:false,
    rehearsal,tagSetId:rehearsal?-1:71,...(menu?{startMethod:"menu"}:{}),
    home:{logo:0,player:cpu?"CPU":"Harbor",port:cpu?5:1},away:{logo:32,player:"Summit",port:0}});
  book=saveSnapshot(book,game,lineup);
  const pack={packSha256:"a".repeat(64),[menu?"lineupSha256":"hudSha256"]:"b".repeat(64)};
  book.games[0].pack=pack;
  const matchup={format:"mssb-stock-matchup-v1",lineup,...pack};
  const common={GameID:"46bdc3ebb41bf",Version:"2.3.0",TagSetID:lineup.tagSetId,StadiumID:lineup.stadium,
    "Loaded from HUD":Number(!menu),"Innings Selected":9,"Away Score":3,"Home Score":1};
  const stats={},rows={};
  for (const [index,label] of ["Away","Home"].entries()) {
    const side=lineup[label.toLowerCase()];
    common[label+" Logo"]=stockLogos[side.logo];
    common[label+" Player"]=side.player;
    rows[label+" Port"]=side.port;
    for (const [i,p] of side.players.entries()) {
      const key=label+" Roster "+i, pitcher=p.fieldingPosition===0;
      const row={Team:String(index),RosterID:i,CharID:p.character,Superstar:0,Captain:Number(p.captain),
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
  const hud={...common,...rows,...Events.at(-1),"Event Num":"53b","Star Skills On":1,"Mercy On":0};
  const opening={...hud,...Events[0],"Event Num":"0a"};
  return {book,matchup,opening,hud,report};
}
