// One club as a Project Rio roster file, format 1, as in Rio 2.3.2. Rio keeps keys that it does not know,
// so the permanent identity and the names of the uniforms travel along.
import {club,validateBook} from "./league-book.mjs";
import {roster} from "./league-transactions.mjs";
import {captainSlots,positions} from "./rio-roster.mjs";
import {stockCharacters,stockLogos} from "./stock-results.mjs";
import {clubArt,loadClubArt} from "./season-art.mjs";

const painted=art=>Object.values(art).some(layer=>Object.keys(layer).length);

export function rioRoster(book,teamId,{logo,uniforms={}}={}) {
  const team=club(book,teamId);
  if (!team) throw Error("Choose a club.");
  const person=r=>{
    if (r.source==null) return {};
    const hands=book.hands[r.playerId] ?? {bat:0,field:0};
    const [home,away]=uniforms[r.playerId] ?? [];
    return {CharID:r.source,"Batting Hand":hands.bat,"Fielding Hand":hands.field,
      "Player ID":r.playerId,"Player Name":r.label || stockCharacters[r.source],
      ...(r.number ? {"Jersey Number":r.number} : {}),
      ...(home ? {"Home Uniform":home} : {}),...(away ? {"Away Uniform":away} : {})};
  };
  const reserve=book.reserves?.[teamId];
  return {"Roster Format":1,ID:teamId.replaceAll("-","").toLowerCase(),Name:team.league.displayName,
    ...(logo===undefined ? {} : {Logo:logo}),
    // Rio refuses a tenth entry in Players and keeps a list that it does not know.
    ...(reserve?.source!=null ? {Bench:[person(reserve)]} : {}),
    Players:team.rows.map(r=>({...person(r),"Fielding Position":r.pos,
      Superstar:Number(Boolean(r.star)),Captain:Number(Boolean(r.captain))}))};
}

// A player without an away uniform wears the home uniform, so there is one only where the pictures differ.
// The two names cannot say "plain on the road": without away art, the home uniform is worn there too.
export function clubUniforms(book,teamId,profiles) {
  const team=club(book,teamId),names={},uniforms={},used=new Set();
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
      uniforms[name]={character:r.source,art};
      return name;
    };
    const pair=same ? [add(h,base)] : [add(h,base+"-home"),add(a,base+"-away")];
    if (pair.some(Boolean)) names[r.playerId]=pair;
  }
  return {names,uniforms};
}

function check(ok,message) {
  if (!ok) throw Error(message);
}
const record=x=>x && typeof x==="object" && !Array.isArray(x);
const compact=id=>id.replaceAll("-","").toLowerCase();

// Reads a lineup that was changed in Rio's Rosters window. Rio decides order, positions, hands, captain
// and Superstars. Front Office decides who is on the club, the names, the numbers and the artwork. So it reads
// files with "Home Uniform" and "Away Uniform" and older ones with "Look" and "Away Look" alike.
export function readRioRoster(book,doc) {
  check(record(doc) && Number.isInteger(doc["Roster Format"]),"Choose a roster file from Rio's Rosters folder.");
  check(doc["Roster Format"]===1,"This roster comes from a newer Rio. Front Office reads roster format 1.");
  check(typeof doc.ID==="string" && Array.isArray(doc.Players),"Choose a roster file from Rio's Rosters folder.");
  const team=book.teams.find(t=>compact(t.league.teamId)===compact(doc.ID));
  check(team,"This roster does not belong to a club of this season. Save the club from Front Office first, and change that file in Rio.");
  const id=team.league.teamId,name=team.league.displayName;
  const people=roster(book,team).filter(r=>r.source!=null);
  const label=r=>(r.number ? "#"+r.number+" · " : "")+(r.label || stockCharacters[r.source]);
  check(doc.Players.length===9 && doc.Players.every(record),name+" needs nine batters in Rio.");

  const used=new Set();
  const rows=doc.Players.map((p,i)=>{
    const spot="Spot "+(i+1);
    const flag=key=>{
      check([undefined,0,1].includes(p[key]),spot+" has a wrong value for "+key+".");
      return p[key]===1;
    };
    const char=p.CharID;
    check(Number.isInteger(char) && stockCharacters[char],spot+" has no character in Rio.");
    let person;
    if (p["Player ID"]!==undefined) {
      person=people.find(r=>r.playerId===p["Player ID"]);
      check(person,spot+" has a player who is not on "+name+". Trades happen in Front Office, not in Rio.");
      // Rio keeps the extra keys when somebody picks another character for the spot.
      check(person.source===char,spot+" says "+label(person)+", but the character is "+stockCharacters[char]+
        ". Rio keeps the old player ID when you change a character. Move the players in Rio instead, or save the club from Front Office again.");
    } else {
      const same=people.filter(r=>r.source===char && !used.has(r.playerId) &&
        !doc.Players.some(q=>q["Player ID"]===r.playerId));
      check(same.length===1,spot+" has no player ID, and "+(same.length ? name+" has more than one "+stockCharacters[char] :
        "no "+stockCharacters[char]+" of "+name+" is free")+". Save the club from Front Office again.");
      [person]=same;
    }
    check(!used.has(person.playerId),label(person)+" is in the lineup twice.");
    used.add(person.playerId);
    const pos=p["Fielding Position"];
    check(Number.isInteger(pos) && positions[pos],spot+" has no fielding position in Rio.");
    check([0,1].includes(p["Batting Hand"]) && [0,1].includes(p["Fielding Hand"]),spot+" needs both hands in Rio.");
    return {person,pos,hands:{bat:p["Batting Hand"],field:p["Fielding Hand"]},captain:flag("Captain"),star:flag("Superstar")};
  });
  check(new Set(rows.map(r=>r.pos)).size===9,"Two players have the same fielding position in Rio.");
  const captains=rows.filter(r=>r.captain);
  check(captains.length===1 && captainSlots.has(captains[0].person.source),"Choose one captain in Rio who can be a captain.");

  const benched=people.filter(r=>!used.has(r.playerId));
  const before=new Map(team.rows.map((r,i)=>[r.playerId,{...r,order:i}]));
  const hands={...book.hands},changes=[];
  const next=rows.map((r,i)=>{
    const old=before.get(r.person.playerId),was=book.hands[r.person.playerId] ?? {bat:0,field:0},what=[];
    if (!old) what.push("comes in from the bench");
    if (old && old.order!==i) what.push("bats in spot "+(i+1)+" instead of "+(old.order+1));
    if (old && old.pos!==r.pos) what.push("plays "+positions[r.pos]+" instead of "+positions[old.pos]);
    if (was.bat!==r.hands.bat) what.push("bats "+(r.hands.bat ? "left" : "right"));
    if (was.field!==r.hands.field) what.push("throws "+(r.hands.field ? "left" : "right"));
    if (r.captain!==Boolean(old?.captain)) what.push(r.captain ? "is captain" : "is no longer captain");
    if (r.star!==Boolean(old?.star)) what.push(r.star ? "is a Superstar" : "is no longer a Superstar");
    if (what.length) changes.push([label(r.person),what.join(", ")]);
    if (what.some(w=>/^(bats|throws) (left|right)$/.test(w))) hands[r.person.playerId]=r.hands;
    return {...r.person,pos:r.pos,captain:r.captain,star:r.star};
  });
  for (const r of benched) if (before.has(r.playerId)) changes.push([label(r),"goes to the bench"]);
  const reserves={...book.reserves};
  if (benched.length) reserves[id]={...benched[0],captain:false,star:before.has(benched[0].playerId) ? false : benched[0].star};
  const teams=book.teams.map(t=>t===team ? {...team,rows:next} : t);
  return {teamId:id,name,changes,book:validateBook({...book,teams,reserves,hands})};
}

export function rioImport(ctx) {
  const {book,files,prompt,tag,table,commit,message}=ctx;
  return files("Read a Rio roster…",1,([doc])=>{
    const {teamId,name,changes,book:next}=readRioRoster(book,doc);
    if (!changes.length) return message("This roster has the same lineup as "+name+" in Front Office.");
    prompt("Use the lineup from Rio for "+name+"?",[
      table(["Player","Change"],changes),
      tag("small","Names, numbers and who is on the club stay as they are in Front Office. Games that you already confirmed keep their lineup.")],
    "Use this lineup",()=>commit(next,"Lineup of "+name+" taken over from Rio. Confirm each matchup separately.",teamId));
  });
}

export function rioExport(ctx,teamId) {
  const {book,button,prompt,picker,field,tag,invoke,message,form}=ctx;
  return button("Rio roster…",async()=>{
    const team=club(book,teamId);
    const {names,uniforms}=clubUniforms(book,teamId,await loadClubArt(book,team));
    const count=Object.keys(uniforms).length;
    const last=[...book.games].reverse().flatMap(g=>g.lineup ? [g.lineup.away,g.lineup.home] : [])
      .find(s=>s.teamId===teamId);
    const logo=picker([["","Let the game choose"],...stockLogos.map((name,i)=>[i,name])],last?.logo ?? "");
    const withUniforms=tag("input");
    withUniforms.type="checkbox";
    withUniforms.checked=false;
    prompt("Save "+team.league.displayName+" as a Rio roster",[
      tag("p","This file is for the Rosters window of Project Rio 2.3.2. In Rio, select Rosters in the toolbar, then Open Rosters Folder. Save the file there and select Refresh."),
      tag("p","For a scheduled Quick Match, use the Save buttons in the matchup instead. They save the club exactly as it was confirmed."),
      field("Team logo",logo),
      count ? field("Include "+count+(count===1 ? " uniform" : " uniforms")+". Rio 2.3.2 does not show them yet. You need your game disc for this.",withUniforms) :
        tag("small","No artwork is saved for this club, so the file has no uniforms."),
      tag("small","The file has the batting order, positions, hands, captain and Superstars. It also carries the reserve and each player’s ID, name and number. Rio keeps these extras but does not use them yet. Saving over an older file replaces changes made in Rio.")],
    "Save roster…",async()=>{
      const use=withUniforms.checked && count>0;
      const saved=await invoke("save_rio_club",{club:{
        roster:rioRoster(book,teamId,{...(logo.value==="" ? {} : {logo:+logo.value}),uniforms:use ? names : {}}),
        uniforms:use ? uniforms : {}}});
      if (!saved) return;
      form.replaceChildren();
      message("Saved "+saved.path+"."+(saved.uniforms ? " It has "+saved.uniforms+" uniforms with "+saved.pictures+
        " pictures. Keep them private. Rio 2.3.2 does not show them yet." : ""));
    });
  });
}
