// Checks a public season on the server. It refuses every field it does not know, so a whole season
// backup, or a field that must stay private, cannot get onto the website by mistake.
import {captainSlots,characters,positions,stadiums} from "./app-rules.mjs";
import {lineFields,publicFormat} from "./public-season.mjs";

export const publishFormat="mssb-league-publish-v1";
export const maxBytes=1_500_000;
const limits={clubs:64,players:1000,games:2000,trades:1000,moves:64};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class Refused extends Error {}
const fail=(where,what)=>{throw new Refused(where+": "+what);};

const isText=(s,max=64)=>typeof s==="string" && s.length<=max && s.trim()!=="" && !/[\u0000-\u001f\u007f-\u009f]/.test(s);
const isCount=n=>Number.isInteger(n) && n>=0 && n<=65535;
const isIndex=(n,length)=>Number.isInteger(n) && n>=0 && n<length;
const isNumber=s=>typeof s==="string" && /^[0-9]{0,3}$/.test(s);
const isBool=b=>typeof b==="boolean";
const isRioId=n=>Number.isSafeInteger(n) && n>0;
const isHand=h=>h===0 || h===1;

/** Every key must be known, every needed key must be there. */
function shape(where,obj,needed,optional=[]) {
  if (!obj || typeof obj!=="object" || Array.isArray(obj)) fail(where,"this must be an object.");
  for (const key of needed) if (!Object.hasOwn(obj,key)) fail(where,"\""+key+"\" is missing.");
  for (const key of Object.keys(obj)) if (!needed.includes(key) && !optional.includes(key))
    fail(where,"\""+key.slice(0,40)+"\" is not part of the public format. Publish with the publish tool, never the whole backup.");
}
function list(where,value,max) {
  if (!Array.isArray(value)) fail(where,"this must be a list.");
  if (value.length>max) fail(where,"there are more than "+max+" entries.");
}
const need=(ok,where,what)=>{ if (!ok) fail(where,what); };

/** Rio's own numbers for the same club or player, if Rio's league service knows them. Names as in Rio's service. */
function checkRio(where,rio,keys) {
  if (rio===undefined) return;
  shape(where+" rio",rio,[],keys);
  for (const key of keys) need(rio[key]===undefined || (key==="char_id" ? isIndex(rio[key],characters.length) : isRioId(rio[key])),
    where,"check \"rio."+key+"\".");
}

function checkClub(club,where,players,used) {
  shape(where,club,["id","name","code","primary","secondary","stadium","lineup","bench"],["rioName","rio"]);
  checkRio(where,club.rio,["team_id"]);
  need(typeof club.id==="string" && uuid.test(club.id),where,"check the club ID.");
  need(isText(club.name),where,"check the club name.");
  need(typeof club.code==="string" && /^[A-Z0-9]{2,5}$/.test(club.code),where,"check the club code.");
  for (const key of ["primary","secondary"])
    need(typeof club[key]==="string" && /^#[0-9a-f]{6}$/i.test(club[key]),where,"check the "+key+" color.");
  need(club.rioName===undefined || isText(club.rioName,30),where,"check the Rio name.");
  if (club.stadium!==null) {
    shape(where+" stadium",club.stadium,["kind"],["name"]);
    need(club.stadium.kind==="flex" ? club.stadium.name===undefined :
      ["fixed","wild"].includes(club.stadium.kind) && stadiums.includes(club.stadium.name),where,"check the stadium.");
  }
  const claim=n=>{
    need(isIndex(n,players.length) && !used.has(n),where,"a player is unknown or belongs to two spots.");
    need(players[n].charId!==null && players[n].battingHand!==null,where,"a player on a club needs a character and hands.");
    used.add(n);
  };
  need(Array.isArray(club.lineup) && club.lineup.length===9,where,"a club needs nine batting spots.");
  for (const spot of club.lineup) {
    if (spot===null) continue;
    shape(where+" lineup",spot,["player","fieldingPos","captain","superstar"]);
    claim(spot.player);
    need(isIndex(spot.fieldingPos,positions.length) && isBool(spot.captain) && isBool(spot.superstar),where,"check positions, captain and Superstars.");
    need(!spot.captain || captainSlots.has(players[spot.player].charId),where,"this captain cannot be a captain.");
  }
  if (club.bench!==null) claim(club.bench);
}

function checkGame(g,where,season,clubs) {
  const series=["seriesId","week","game","of","playoff","host","stadiumOwner"];
  const inSeries=g && typeof g==="object" && Object.hasOwn(g,"seriesId");
  shape(where,g,["id","round","away","home",...(inSeries ? series : [])],["result"]);
  need(typeof g.id==="string" && uuid.test(g.id),where,"check the game ID.");
  need(isText(g.round),where,"check the round.");
  need(clubs.has(g.away) && clubs.has(g.home) && g.away!==g.home,where,"choose two clubs of this season.");
  if (inSeries) need(typeof g.seriesId==="string" && uuid.test(g.seriesId) &&
    (g.week==="Floating" || Number.isInteger(g.week) && g.week>0 && g.week<1000) &&
    Number.isInteger(g.of) && g.of>=1 && g.of<=99 && Number.isInteger(g.game) && g.game>=1 && g.game<=g.of &&
    isBool(g.playoff) && [g.away,g.home].includes(g.host) && [g.away,g.home].includes(g.stadiumOwner),where,"check the series.");
  if (g.result===undefined) return;
  const r=g.result;
  shape(where+" result",r,["away","home","lines"],["stadium"]);
  need(isCount(r.away) && isCount(r.home),where,"check the score.");
  need(r.stadium===undefined || r.stadium==="Rio random" || stadiums.includes(r.stadium),where,"check the stadium.");
  need(Array.isArray(r.lines) && r.lines.length===18,where,"a result needs 18 player lines.");
  const seen=new Set();
  for (const line of r.lines) {
    need(Array.isArray(line) && line.length===lineFields.length,where,"a player line has the wrong length.");
    const [player,number,name,ab,hits,hr]=line;
    need(isIndex(player,season.players.length) && !seen.has(player),where,"a player is unknown or listed twice.");
    seen.add(player);
    need(isNumber(number) && isText(name),where,"check names and numbers.");
    for (let i=3;i<line.length;i++) need(isCount(line[i]),where,"check the stats.");
    need(hr<=hits && hits<=ab,where,"home runs, hits and at bats do not fit together.");
  }
}

export function checkSeason(s) {
  const top="Season";
  shape(top,s,["format","id","name","series","rio","lineFields","clubs","players","games","trades"]);
  need(s.format===publicFormat,top,"this website reads "+publicFormat+". Update the website or the publish tool.");
  need(typeof s.id==="string" && uuid.test(s.id),top,"check the season ID.");
  need(isText(s.name),top,"check the season name.");
  need(isBool(s.series),top,"check the type of season.");
  shape("Rio",s.rio,["version","tag_set_id"]);
  need(s.rio.version===null || isText(s.rio.version,20),"Rio","check the version.");
  need(s.rio.tag_set_id===null || isRioId(s.rio.tag_set_id),"Rio","check the game mode.");
  need(JSON.stringify(s.lineFields)===JSON.stringify(lineFields),top,"the order of the stats has changed.");
  for (const key of ["clubs","players","games","trades"]) list(top+" "+key,s[key],limits[key]);

  const ids=new Set();
  const unique=(id,where)=>{ need(!ids.has(id),where,"this ID is used twice."); ids.add(id); };
  s.players.forEach((p,i)=>{
    const where="Player "+(i+1);
    shape(where,p,["id","name","number","charId","battingHand","fieldingHand"],["rio"]);
    checkRio(where,p.rio,["league_character_id","char_id","copy_num"]);
    need(p.rio?.char_id===undefined || p.rio.char_id===p.charId,where,"\"rio.char_id\" is another character.");
    need(typeof p.id==="string" && uuid.test(p.id),where,"check the player ID.");
    unique(p.id,where);
    need(isText(p.name) && isNumber(p.number),where,"check the name and number.");
    need(p.charId===null ? p.battingHand===null && p.fieldingHand===null :
      isIndex(p.charId,characters.length) && (isHand(p.battingHand) && isHand(p.fieldingHand) || p.battingHand===null && p.fieldingHand===null),
      where,"check the character and hands.");
  });
  const clubs=new Set(),codes=new Set(),used=new Set();
  s.clubs.forEach((c,i)=>{
    const where="Club "+(i+1);
    checkClub(c,where,s.players,used);
    unique(c.id,where);
    need(!codes.has(c.code),where,"two clubs have the same code.");
    codes.add(c.code);
    clubs.add(c.id);
  });
  s.games.forEach((g,i)=>{
    checkGame(g,"Game "+(i+1),s,clubs);
    unique(g.id,"Game "+(i+1));
  });
  s.trades.forEach((t,i)=>{
    const where="Trade "+(i+1);
    list(where,t,limits.moves);
    need(t.length>0,where,"it has no moves.");
    for (const m of t) {
      const stadium=m && typeof m==="object" && Object.hasOwn(m,"stadium");
      shape(where,m,[stadium ? "stadium" : "player","from","to"]);
      need(clubs.has(m.from) && clubs.has(m.to) && m.from!==m.to,where,"check the clubs.");
      need(stadium ? m.stadium===true : isIndex(m.player,s.players.length),where,"check the player.");
    }
  });
  return s;
}

export function checkPublish(doc,now) {
  shape("Publish",doc,["format","replaces","savedAt","season"],["allowOlder"]);
  need(doc.format===publishFormat,"Publish","this website reads "+publishFormat+". Update the website or the publish tool.");
  need(Number.isSafeInteger(doc.replaces) && doc.replaces>=0,"Publish","\"replaces\" must be the version that is live now, or 0.");
  need(Number.isSafeInteger(doc.savedAt) && doc.savedAt>0,"Publish","\"savedAt\" must be a time in milliseconds.");
  need(doc.savedAt<now+86_400_000,"Publish","the season was saved in the future. Check the clock of the computer.");
  need(doc.allowOlder===undefined || isBool(doc.allowOlder),"Publish","\"allowOlder\" must be true or false.");
  checkSeason(doc.season);
  return doc;
}
