import {uuid} from "./league.mjs";
import {createSeason,stadiums,validateBook} from "./league-book.mjs";
import {captainSlots} from "./rio-roster.mjs";
import {registerClub} from "./season-match.mjs";
import {stockCharacters} from "./stock-results.mjs";

export const draftHeaders=Object.freeze([
  "version","code","club","rio","primary","secondary","venue","stadium",
  "spot","source","name","number","bat","throw","captain","playerId"
]);
export const draftGuide="Use the version 1 CSV template. Repeat club details on ten rows per club. "+
  "Enter spots 1–9 and reserve, Rio character names or IDs 0–53, and L or R for each hand. "+
  "Leave playerId blank for new players. Import creates a separate unlocked season.";

function check(ok,line,message) {
  if (!ok) throw Error("Line "+line+" · "+message);
}

function cells(row,line) {
  const values=[];
  let i=0;
  while (true) {
    let value="";
    if (row[i]==='"') {
      i++;
      while (true) {
        check(i<row.length,line,"Close the quoted field. Keep one player per line.");
        const ch=row[i++];
        if (ch!=='"') value+=ch;
        else if (row[i]==='"') {value+='"';i++;}
        else break;
      }
      check(i===row.length || row[i]===",",line,"Use a comma after a closing quote.");
    } else {
      const start=i;
      while (i<row.length && row[i]!==",") i++;
      value=row.slice(start,i);
      check(!value.includes('"'),line,"Quote the whole field and double any quotes inside it.");
    }
    check(!/\p{Cc}/u.test(value),line,"Remove control characters.");
    values.push(value.trim());
    if (i===row.length) break;
    i++;
  }
  check(values.length===draftHeaders.length,line,"Expected "+draftHeaders.length+" columns. Found "+values.length+".");
  return values;
}

function clubFields(row,line) {
  const {club:name,rio,stadium}=row;
  const code=row.code.toUpperCase(), kind=row.venue.toLowerCase();
  check(/^[A-Z0-9]{2,5}$/.test(code),line,"Enter a club code of 2–5 letters or digits.");
  check(name && name.length<=64,line,"Enter a club name of 1–64 characters.");
  check(!rio || (new TextEncoder().encode(rio).length<=30 && !/^[+]|[\s_"\\-]/u.test(rio) && rio!=="CPU"),
    line,"Enter an exact Rio name up to 30 UTF-8 bytes, or leave rio blank.");
  for (const key of ["primary","secondary"])
    check(/^#[a-f0-9]{6}$/i.test(row[key]),line,"Enter "+key+" as a color such as #184976.");
  check(["fixed","wild","flex"].includes(kind),line,"Use fixed, wild or flex for venue.");
  if (kind==="flex") check(!stadium,line,"Leave stadium blank for Flex.");
  else check(stadiums.includes(stadium),line,"Use one of these stadiums — "+stadiums.join(", ")+".");
  return {name,code,rio,primary:row.primary.toLowerCase(),secondary:row.secondary.toLowerCase(),kind,stadium};
}

function playerFields(row,line,ids) {
  const source=/^(0|[1-9]\d?)$/.test(row.source) ? Number(row.source) : stockCharacters.indexOf(row.source);
  check(stockCharacters[source],line,"Use a character ID from 0 to 53 or the exact Rio character name.");
  check(row.name.length<=64,line,"Limit player names to 64 characters.");
  check(/^\d{0,3}$/.test(row.number),line,"Enter up to three digits for number.");
  const hand=key=>{
    const value=row[key].toLowerCase();
    check(["r","right","l","left"].includes(value),line,"Enter L or R for "+key+".");
    return Number(value==="l" || value==="left");
  };
  const flag=row.captain.toLowerCase();
  check(["","yes","true","1","no","false","0"].includes(flag),line,"Use yes, no or blank for captain.");
  const captain=flag==="" ? undefined : ["yes","true","1"].includes(flag);
  const playerId=row.playerId.toLowerCase();
  if (playerId) {
    check(uuid.test(playerId),line,"Enter a version 4 playerId UUID or leave it blank.");
    check(!ids.has(playerId),line,"Duplicate playerId from line "+ids.get(playerId)+".");
    ids.set(playerId,line);
  }
  return {source,label:row.name,number:row.number,bat:hand("bat"),field:hand("throw"),captain,playerId};
}

function addClub(book,{info,line,spots,captain}) {
  const players=Array.from({length:10},(_,index)=>spots.get(index+1));
  const missing=players.flatMap((p,i)=>p ? [] : [i===9 ? "reserve" : i+1]);
  check(!missing.length,line,info.code+" has "+spots.size+" of 10 players. Missing spots "+missing.join(", ")+".");
  const next=registerClub(book,{...info,players});
  const team=next.teams.at(-1);
  const rows=[...team.rows,next.reserves[team.league.teamId]];
  const selected=captain ?? players.slice(0,9).find(p=>p.captain!==false && captainSlots.has(p.source));
  rows.forEach((row,i)=>{
    row.captain=players[i]===selected;
    const id=players[i].playerId;
    if (id) {
      next.hands[id]=next.hands[row.playerId];
      delete next.hands[row.playerId];
      row.playerId=id;
    }
  });
  return validateBook(next);
}

export function parseDraft(text,seasonName) {
  if (typeof text!=="string" || text.includes("\uFFFD")) throw Error("Choose a UTF-8 CSV file.");
  const lines=text.replace(/^\uFEFF/,"").split(/\r\n?|\n/);
  const headers=cells(lines[0],1);
  check(draftHeaders.every((h,i)=>headers[i]===h),1,"Use the column names and order in the version 1 CSV template.");
  const clubs=new Map(),ids=new Map();
  for (let i=1;i<lines.length;i++) {
    if (!lines[i].trim()) continue;
    const line=i+1,values=cells(lines[i],line);
    const row=Object.fromEntries(draftHeaders.map((key,index)=>[key,values[index]]));
    check(row.version==="1",line,"Set version to 1.");
    const info=clubFields(row,line);
    if (!clubs.has(info.code)) clubs.set(info.code,{info,line,spots:new Map()});
    const group=clubs.get(info.code);
    for (const key of Object.keys(info))
      check(group.info[key]===info[key],line,info.code+" club details differ from line "+group.line+" ("+key+").");
    check(/^([1-9]|10|reserve)$/i.test(row.spot),line,"Use spot 1–9 or reserve.");
    const spot=row.spot.toLowerCase()==="reserve" ? 10 : Number(row.spot);
    check(!group.spots.has(spot),line,"Duplicate spot "+row.spot+" for "+info.code+".");
    const p=playerFields(row,line,ids);
    if (p.captain) {
      check(spot!==10 && captainSlots.has(p.source),line,"Choose an active captain-eligible character.");
      check(!group.captain,line,"Choose only one captain for "+info.code+".");
      group.captain=p;
    }
    group.spots.set(spot,p);
  }
  check(clubs.size,2,"Enter ten player rows for each club.");
  let book=createSeason(seasonName,{allStar:true});
  for (const group of clubs.values()) book=addClub(book,group);
  return book;
}
