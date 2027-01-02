// Checks what a league's website sent and keeps only the fields that are known here. Strangers run these
// websites. The fields are described in tools/league-host/API.md.
import {stockCharacters} from "./stock-hud.mjs";

const newer="This league needs a newer Front Office. Download the newest one, then try again.";
const wrong="The website sent something that Front Office does not understand. Tell your organizer.";
export const notALeague="There is no league at this address. Ask your organizer for the address of your league's website.";

const need=(ok,text=wrong)=>{ if (!ok) throw Error(text); };
const control=/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
// Signs that turn the writing direction around. They could make the text next to a name unreadable.
const direction=/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const text=(max=64)=>v=>{
  need(typeof v==="string" && v.length<=max && !control.test(v));
  const clean=v.replace(direction,"");
  need(clean.trim()!=="");
  return clean;
};
const like=pattern=>v=>{ need(typeof v==="string" && pattern.test(v)); return v; };
const int=(min,max)=>v=>{ need(Number.isInteger(v) && v>=min && v<=max); return v; };
const one=(...values)=>v=>{ need(values.includes(v)); return v; };
const bool=one(true,false);
const maybe=check=>v=>v===undefined ? undefined : check(v);
const orNull=check=>v=>v===undefined || v===null ? null : check(v);
const list=(max,check,min=0)=>v=>{ need(Array.isArray(v) && v.length>=min && v.length<=max); return v.map(x=>check(x)); };
const shape=fields=>v=>{
  need(v && typeof v==="object" && !Array.isArray(v));
  const out={};
  for (const [key,check] of Object.entries(fields)) {
    const value=check(Object.hasOwn(v,key) ? v[key] : undefined);
    if (value!==undefined) out[key]=value;
  }
  return out;
};

export const idPattern="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const id=like(new RegExp("^"+idPattern+"$"));
const count=int(0,1e6), number=like(/^[0-9]{0,3}$/), color=like(/^#[0-9a-f]{6}$/i);
const character=int(0,stockCharacters.length-1), hand=one(0,1), rioId=int(1,Number.MAX_SAFE_INTEGER);
const time=v=>{
  need(typeof v==="string" && v.length<=40 && Number.isFinite(Date.parse(v)));
  return new Date(v).toISOString();
};

const stats={games:count,ab:count,hits:count,hr:count,rbi:count,walks:count,outs:count,strikeouts:count};
const person={id,name:text(),number,charId:orNull(character),charName:orNull(text()),club:orNull(id),
  rio:orNull(shape({league_character_id:maybe(rioId),char_id:maybe(character),copy_num:maybe(rioId)}))};
const club=shape({id,name:text(),code:like(/^[A-Z0-9]{2,5}$/),primary:color,secondary:color,
  stadium:orNull(shape({kind:one("fixed","wild","flex"),name:maybe(text())})),
  rio:orNull(shape({team_id:maybe(rioId)})),rioName:maybe(text(30))});
const rule=one("series","simple");
const standing=shape({club:id,rank:int(1,64),tied:bool,wins:count,losses:count,ties:count,runs:count,allowed:count,
  differential:int(-1e6,1e6),headToHead:orNull(int(-1e6,1e6))});
const week=v=>v==="Floating" ? v : int(1,999)(v);
const game=shape({id,round:text(),away:id,home:id,
  seriesId:maybe(id),week:maybe(week),game:maybe(int(1,99)),of:maybe(int(1,99)),playoff:maybe(bool),host:maybe(id),stadiumOwner:maybe(id),
  result:maybe(shape({away:count,home:count,stadium:maybe(text())}))});
const move=v=>shape(v?.stadium===true ? {stadium:bool,from:id,to:id} : {player:id,name:text(),from:id,to:id})(v);
const trades=list(1000,list(64,move,1));
const rioSettings=shape({version:orNull(text(20)),tag_set_id:orNull(rioId)});

const head={format:text(),season:shape({id,name:text()}),version:rioId,publishedAt:time};
const roster={...person,charId:character,battingHand:hand,fieldingHand:hand,stats:shape(stats)};
const rosterPerson={"CharID":maybe(character),"Batting Hand":maybe(hand),"Fielding Hand":maybe(hand),
  "Player ID":maybe(id),"Player Name":maybe(text()),"Jersey Number":maybe(number)};

const pages={
  seasons:["api",shape({seasons:list(100,shape({id,name:text()}))})],
  season:["api",shape({...head,rio:rioSettings,standings:shape({rule,rows:list(64,standing)}),clubs:list(64,club),
    games:list(2000,game),trades,players:list(1000,shape({...person,...stats}))})],
  club:["api",shape({...head,club,standing:maybe(standing),rule,
    lineup:list(9,orNull(shape({...roster,battingOrder:int(0,8),fieldingPos:int(0,8),captain:bool,superstar:bool})),9),
    bench:orNull(shape(roster)),former:list(1000,shape({...person,stats:shape(stats)})),clubs:list(64,club),games:list(2000,game),trades})],
  // "uniforms" is always empty in version 1, so nothing is known about its entries yet.
  manifest:["manifest",shape({...head,rio:rioSettings,
    clubs:list(64,shape({id,name:text(),code:like(/^[A-Z0-9]{2,5}$/),rio:orNull(shape({team_id:maybe(rioId)})),roster:like(new RegExp("^rosters/"+idPattern+"\\.json$"))})),
    uniforms:()=>[]})],
  roster:[null,shape({"Roster Format":one(1),ID:like(/^[0-9a-f]{32}$/),Name:text(),Logo:maybe(int(0,47)),
    Bench:maybe(list(1,shape(rosterPerson))),
    Players:list(9,shape({...rosterPerson,"Fielding Position":maybe(int(0,8)),Superstar:hand,Captain:hand}),9)})]
};

function checkFormat(doc,family) {
  const found=doc && typeof doc==="object" ? doc[family ? "format" : "Roster Format"] : undefined;
  const version=family ? Number(new RegExp("^mssb-league-"+family+"-v([0-9]{1,6})$").exec(found)?.[1]) : found;
  need(!(version>1),newer);
  need(version===1,notALeague);
}

/** Every club, player and game appears once, and everything else points to one of them. */
function checkLinks(doc) {
  const unique=rows=>{
    const ids=new Set(rows.map(r=>r.id));
    need(ids.size===rows.length);
    return ids;
  };
  const clubs=unique(doc.clubs), known=key=>need(clubs.has(key));
  unique(doc.games);
  for (const g of doc.games) {
    known(g.away);
    known(g.home);
    need(g.away!==g.home);
  }
  for (const m of doc.trades.flat()) {
    known(m.from);
    known(m.to);
  }
  if (doc.standings) doc.standings.rows.forEach(r=>known(r.club));
  const players=doc.players ?? [...doc.lineup,doc.bench].filter(Boolean);
  unique(players);
  for (const p of [...players,...doc.former ?? []]) if (p.club!==null) known(p.club);
}

/**
 * @param page  what was asked: {kind,season,club}
 * @param body  the answer as text
 * @returns a clean copy
 */
export function readAnswer(page,body) {
  let doc;
  try { doc=JSON.parse(body); }
  catch { throw Error(notALeague); }
  const [family,check]=pages[page.kind];
  checkFormat(doc,family);
  const clean=check(doc);
  if (clean.season) need(clean.season.id===page.season);
  if (page.kind==="season" || page.kind==="club") checkLinks(clean);
  if (page.kind==="club") need(clean.club.id===page.club && clean.clubs.some(c=>c.id===page.club));
  if (page.kind==="roster") need(clean.ID===page.club.replaceAll("-",""));
  return clean;
}

/** The roster file and the club's page come from two visits. True if both show the same players. */
export function sameRoster(page,roster) {
  const ids=rows=>rows.map(r=>r ?? null).join();
  return ids(page.lineup.map(p=>p?.id))===ids(roster.Players.map(p=>p["Player ID"])) &&
    page.bench?.id===roster.Bench?.[0]["Player ID"];
}
