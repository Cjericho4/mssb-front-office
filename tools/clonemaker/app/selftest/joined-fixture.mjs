// A joined league as the app hands it to the screens of a player, made with the website's own code.
import {publicSeason} from "../../../league-host/src/public-season.mjs";
import {buildPage} from "../../../league-host/src/pages.mjs";
import {createSeason,lockSeason} from "../ui/league-book.mjs";
import {registerClub} from "../ui/season-match.mjs";

/** scores: {game number in the schedule: [away, home]}. change: last edits to the public copy. */
export function joined(book,clubId,{scores={},change=()=>{},rioVersion="2.3.2",gameMode=71}={}) {
  const s=publicSeason(book,{rioVersion,gameMode});
  for (const [n,[away,home]] of Object.entries(scores)) s.games[n].result={away,home,lines:[]};
  change(s);
  const head={season:{id:s.id,name:s.name},version:3,publishedAt:"2027-01-01T20:15:00.000Z"};
  const pages=Object.fromEntries(s.clubs.map(c=>[c.id,{...head,...buildPage(s,"clubs/"+c.id)}]));
  const rosters=Object.fromEntries(s.clubs.map(c=>[c.id,buildPage(s,"rosters/"+c.id+".json")]));
  return structuredClone({id:s.id,site:"https://league.example",clubId,manifest:{...head,...buildPage(s,"manifest")},
    season:{...head,...buildPage(s,"")},clubs:pages,rosters,fetchedAt:1798834500000,stale:false});
}

export function clubs(stadiums=[["fixed","Mario Stadium"],["fixed","DK Jungle"],["fixed","Mario Stadium"],["flex"]]) {
  let book=createSeason("Lakeside League",{allStar:true});
  for (const [i,[kind,stadium]] of stadiums.entries()) book=registerClub(book,{
    name:["Ironwood Owls","Copper Canyon Comets","Salt Marsh Herons","Juniper Foxes"][i],code:["IRO","CCC","SMH","JUN"][i],rio:"Player"+i,
    primary:"#1d5c4a",secondary:"#e8c468",kind,stadium,players:[2,2,1,3,4,5,6,7,8,15].map((source,n)=>
      ({source,number:String(n+1),label:["Biscuit","Timber","","Pocket"][n],field:0}))});
  return lockSeason(book);
}
