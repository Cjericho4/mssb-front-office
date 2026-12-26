// One club as a Project Rio roster file. The keys and values are the ones of Rio's roster-manager
// branch, format 1. Rio keeps keys that it does not know, so the permanent identity travels along.
import {club} from "./league-book.mjs";
import {roster} from "./league-transactions.mjs";
import {stockCharacters,stockLogos} from "./stock-results.mjs";
import {clubArt,loadClubArt} from "./season-art.mjs";

const painted=art=>Object.values(art).some(layer=>Object.keys(layer).length);

export function rioRoster(book,teamId,{logo,looks={}}={}) {
  const team=club(book,teamId);
  if (!team) throw Error("Choose a club.");
  const person=r=>{
    if (r.source==null) return {};
    const hands=book.hands[r.playerId] ?? {bat:0,field:0};
    const [look,away]=looks[r.playerId] ?? [];
    return {CharID:r.source,"Batting Hand":hands.bat,"Fielding Hand":hands.field,
      "Player ID":r.playerId,"Player Name":r.label || stockCharacters[r.source],
      ...(r.number ? {"Jersey Number":r.number} : {}),
      ...(look ? {Look:look} : {}),...(away ? {"Away Look":away} : {})};
  };
  const reserve=book.reserves?.[teamId];
  return {"Roster Format":1,ID:teamId.replaceAll("-","").toLowerCase(),Name:team.league.displayName,
    ...(logo===undefined ? {} : {Logo:logo}),
    // Rio refuses a tenth entry in Players and keeps a list that it does not know.
    ...(reserve?.source!=null ? {Bench:[person(reserve)]} : {}),
    Players:team.rows.map(r=>({...person(r),"Fielding Position":r.pos,
      Superstar:Number(Boolean(r.star)),Captain:Number(Boolean(r.captain))}))};
}

// Home art is the default. A separate away look exists only where the pictures differ.
export function clubLooks(book,teamId,profiles) {
  const team=club(book,teamId),names={},looks={},used=new Set();
  const home=clubArt(book,team,"home",profiles),away=clubArt(book,team,"away",profiles);
  for (const r of roster(book,team)) {
    if (r.source==null) continue;
    const [h,a]=[home[r.playerId],away[r.playerId]];
    const same=JSON.stringify(h)===JSON.stringify(a);
    const word=(r.label || stockCharacters[r.source]).normalize("NFKD").toLowerCase()
      .replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,24).replace(/-+$/,"") || "player";
    let size=4,base;
    do base=[word,r.number,r.playerId.replaceAll("-","").toLowerCase().slice(0,size++)].filter(Boolean).join("-");
    while (used.has(base));
    used.add(base);
    const add=(art,name)=>{
      if (!painted(art)) return undefined;
      looks[name]={character:r.source,art};
      return name;
    };
    const pair=same ? [add(h,base)] : [add(h,base+"-home"),add(a,base+"-away")];
    if (pair.some(Boolean)) names[r.playerId]=pair;
  }
  return {names,looks};
}

export function rioExport(ctx,teamId) {
  const {book,button,prompt,picker,field,tag,invoke,message,form}=ctx;
  return button("Rio roster…",async()=>{
    const team=club(book,teamId);
    const {names,looks}=clubLooks(book,teamId,await loadClubArt(book,team));
    const count=Object.keys(looks).length;
    const last=[...book.games].reverse().flatMap(g=>g.lineup ? [g.lineup.away,g.lineup.home] : [])
      .find(s=>s.teamId===teamId);
    const logo=picker([["","Let the game choose"],...stockLogos.map((name,i)=>[i,name])],last?.logo ?? "");
    const withLooks=tag("input");
    withLooks.type="checkbox";
    withLooks.checked=count>0;
    prompt("Save "+team.league.displayName+" as a Rio roster",[
      tag("p","This file is for the Rosters window that Project Rio is building. Rio 2.3.0 does not have it yet."),
      field("Team logo",logo),
      count ? field("Include "+count+(count===1 ? " player look" : " player looks")+". You need your game disc for this.",withLooks) :
        tag("small","No artwork is saved for this club, so the file has no player looks."),
      tag("small","The file has the batting order, positions, hands, captain and Superstars. It also carries the reserve and each player’s ID, name and number. Rio keeps these extras but does not use them yet. Saving over an older file replaces changes made in Rio.")],
    "Save roster…",async()=>{
      const use=withLooks.checked && count>0;
      const saved=await invoke("save_rio_club",{club:{
        roster:rioRoster(book,teamId,{...(logo.value==="" ? {} : {logo:+logo.value}),looks:use ? names : {}}),
        looks:use ? looks : {}}});
      if (!saved) return;
      form.replaceChildren();
      message("Saved "+saved.path+"."+(saved.looks ? " It has "+saved.looks+" looks with "+saved.pictures+
        " pictures. Keep them private. Rio does not use them yet." : ""));
    });
  });
}
