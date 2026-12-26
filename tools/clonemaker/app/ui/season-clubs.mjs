import {bookExport} from "./season-book.mjs";
import {rioExport,rioImport} from "./season-rio.mjs";
import {newId} from "./league.mjs";
import {captainSlots,positions} from "./rio-roster.mjs";
import {club,lockSeason,rotateReserve,saveClub,setHands,setReserve,setVenue,stadiums,validateBook} from "./league-book.mjs";
import {roster} from "./league-transactions.mjs";
import {stockCharacters,stockHands} from "./stock-results.mjs";
import {registerClub,changePlayer} from "./season-match.mjs";

const numbered=items=>items.map((item,i)=>[i,item]);
const venues=[["fixed","Fixed"],["wild","Wild Card"],["flex","Flex"]];
const parks=stadiums.map(v=>[v,v]);
const hands=numbered(stockHands);
const characters=[["","Choose…"],...numbered(stockCharacters).sort((a,b)=>a[1].localeCompare(b[1]))];
const venueLabel=v=>!v ? "Set stadium" : v.kind==="flex" ? "Flex" : v.stadium+(v.kind==="wild" ? " · Wild Card" : "");
const id=t=>t.league.teamId;

export function drawClubs(ctx) {
  const {book,page,chosen,tag,group,table,field,picker,button,input,prompt,files,commit,player,
    crest,add,validateTeam,act,selectClub,go}=ctx;
  function stadiumControls(v) {
    const kind=picker(venues,v?.kind),stadium=picker(parks,v?.stadium);
    const update=()=>{stadium.disabled=kind.value==="flex";};
    kind.onchange=update;
    update();
    if (book.locked) kind.disabled=true;
    return {kind,stadium,box:group("lm-actions",field("Stadium right",kind),field("Stadium",stadium))};
  }
  function registration() {
    const name=input(),code=input("",5),rio=input("",30);
    const main=input("#195448"),trim=input("#c7e691");
    main.type=trim.type="color";
    const v=stadiumControls();
    const rows=Array.from({length:10},(_,index)=>{
      const row=[picker(characters),input(),input("",3),picker(hands),picker(hands)];
      row[2].inputMode="numeric";
      ["Character","Name","Number","Bats","Throws"].forEach((key,i)=>row[i].setAttribute("aria-label",key+" "+(index+1)));
      return row;
    });
    prompt("Add a drafted club",[
      group("lm-actions",field("Club",name),field("Code",code),field("Rio username",rio)),
      group("lm-actions",field("Primary",main),field("Trim",trim),v.box),
      tag("p","Enter nine starters and one reserve. Names and numbers are optional. Use a different name or number for each copy of a character."),
      group("sd-entry",table(["Spot","Character","Player","No.","Bats","Throws"],
        rows.map((r,i)=>[i===9 ? "Bench" : positions[i],...r])))],
    "Save ten players",async()=>{
      const next=registerClub(book,{name:name.value,code:code.value,rio:rio.value,primary:main.value,secondary:trim.value,
        kind:v.kind.value,stadium:v.stadium.value,players:rows.map(([src,label,num,bat,arm])=>({
          source:src.value==="" ? null : Number(src.value),label:label.value,number:num.value,bat:+bat.value,field:+arm.value}))});
      const team=next.teams.at(-1);
      validateTeam(team);
      await commit(next,"Club saved. You can change the roster until the draft is locked.",id(team));
    });
  }
  function seal() {
    const bows=[["","No designated Bowser"]];
    for (const t of book.teams) {
      if (!book.venues[id(t)]) throw Error("Set the stadium for "+t.league.displayName+".");
      if (roster(book,t).some(r=>Object.keys(r.stats || {}).length))
        throw Error("Remove custom stat overrides from "+t.league.displayName+" before locking. This mode uses stock character stats.");
      for (const r of t.rows) if (r.source===9)
        bows.push([r.playerId,t.league.abbreviation+" · "+player(r)+" · "+r.playerId.slice(0,8)]);
    }
    const b=picker(bows);
    prompt("Confirm the completed draft",[
      tag("p",book.teams.length+" clubs. Lock only after you enter the complete draft. Future ownership changes require trades. You can still edit batting order, positions, names, numbers and artwork."),
      field("Captain-locked Bowser, if drafted",b),
      tag("small","Select the designated player. He must be active and captain. This does not apply to other Bowsers.")],
    "Lock draft",async()=>{
      let next=book;
      if (b.value) {
        const team=book.teams.find(t=>t.rows.some(r=>r.playerId===b.value));
        next=changePlayer(book,id(team),team.rows.findIndex(r=>r.playerId===b.value),{captain:true});
      }
      await commit(lockSeason(next,{bowserId:b.value || undefined}),"Draft locked. Open Schedule to set the first series.");
    });
  }
  const actions=group("lm-actions");
  if (!book.locked) {
    actions.append(button("Add club",registration,"lm-primary"),files("Import team…",1,([team])=>add(team)));
    if (book.teams.length>=2) actions.append(button("Lock draft",seal));
  } else actions.append(button("Schedule",()=>go("Schedule")),button("Artwork",()=>go("Artwork")),bookExport(ctx));
  page.append(group("lm-row",tag("h2",book.locked ? "Set your lineup" : "Enter the draft"),actions));
  if (!book.teams.length) {
    page.append(tag("p","Start with the auction results. Enter ten players and one stadium per club. You can also import a Game Plan team file and add the reserve."));
    return;
  }
  const team=club(book,chosen) || book.teams[0], key=id(team);
  const v=book.venues[key],reserve=book.reserves[key];
  const select=picker(book.teams.map(t=>[id(t),t.league.displayName]),key);
  select.onchange=()=>selectClub(select.value);
  function details() {
    const rio=input(team.player,30),name=input(team.league.displayName),code=input(team.league.abbreviation,5);
    const main=input(team.league.primaryColor),trim=input(team.league.secondaryColor);
    main.type=trim.type="color";
    const rights=stadiumControls(v);
    const canEdit=!book.locked || !v || v.kind==="wild" && v.eligible && !v.changed;
    const fields=[group("lm-actions",field("Club",name),field("Code",code),field("Rio username",rio)),
      group("lm-actions",field("Primary",main),field("Trim",trim)),
      canEdit ? rights.box : tag("p","Stadium · "+venueLabel(v))];
    if (canEdit && book.locked) fields.push(tag("small","A new Wild Card owner can switch stadiums once."));
    prompt("Club details",fields,"Save details",async()=>{
      let next=saveClub(book,validateTeam({...team,player:rio.value.trim(),league:{...team.league,
        displayName:name.value.trim(),abbreviation:code.value.trim().toUpperCase(),primaryColor:main.value,secondaryColor:trim.value}}));
      if (canEdit && (!book.locked || !v || rights.stadium.value!==v.stadium))
        next=setVenue(next,key,rights.kind.value,rights.stadium.value);
      await commit(next,"Club details saved.");
    });
  }
  page.append(group("lm-row",group("lm-actions",crest(team.league),field("Club",select),
    group("sd-info",tag("b",team.player || "No Rio name"),tag("small",venueLabel(v)))),group("lm-actions",rioExport(ctx,key),rioImport(ctx),button("Club details",details))));
  function edit(r,i) {
    const active=i<9;
    const current=r?.source!=null ? r : null;
    const label=input(current?.label),number=input(current?.number,3);
    number.inputMode="numeric";
    const src=picker(characters,current?.source);
    const hand=book.hands[current?.playerId],bat=picker(hands,hand?.bat),arm=picker(hands,hand?.field);
    const fields=[group("lm-actions",field("Display name",label),field("Jersey number",number)),
      group("lm-actions",field("Bats",bat),field("Throws",arm))];
    if (!book.locked) fields.unshift(field("Drafted character",src));
    if (current) fields.push(tag("small","Permanent player ID · "+current.playerId));
    if (current && !book.locked) fields.push(tag("small","Changing the character before the draft lock creates a new player ID."));
    prompt(active ? "Player "+(i+1) : "Reserve",fields,"Save player",async()=>{
      if (src.value==="") throw Error("Choose a character.");
      const source=+src.value;
      const row=current?.source===source ? {...current} :
        {source,playerId:newId(),pos:r?.pos ?? 0,star:false,captain:false};
      if (label.value.trim()) row.label=label.value.trim(); else delete row.label;
      if (number.value) row.number=number.value; else delete row.number;
      let next;
      if (active) next=saveClub(book,validateTeam({...team,rows:team.rows.map((p,n)=>i===n ? row : p)}));
      else if (!book.locked) next=setReserve(book,key,row);
      else next=validateBook({...book,reserves:{...book.reserves,[key]:row}});
      await commit(setHands(next,row.playerId,+bat.value,+arm.value),"Saved "+player(row)+".");
    });
  }
  const rows=team.rows.map((r,i)=>{
    const valid=r.source!==null;
    function change(settings) {return commit(changePlayer(book,key,i,settings),"Lineup saved. Confirm each matchup separately.");}
    const order=picker(positions.map((_,j)=>[j,j+1]),i),pos=picker(numbered(positions),r.pos);
    order.setAttribute("aria-label","Batting order for "+player(r));
    pos.setAttribute("aria-label","Position for "+player(r));
    order.onchange=()=>act(()=>change({order:+order.value}));
    pos.onchange=()=>act(()=>change({position:+pos.value}));
    const captain=button("C",()=>change({captain:true}),"sd-toggle");
    captain.setAttribute("aria-label","Captain · "+player(r));
    captain.setAttribute("aria-pressed",String(r.captain));
    captain.disabled=!captainSlots.has(r.source) || team.rows.some(p=>book.bowserId && p.playerId===book.bowserId);
    const star=button("★",()=>change({star:!r.star}),"sd-toggle");
    star.setAttribute("aria-label","Superstar · "+player(r));
    star.setAttribute("aria-pressed",String(r.star));
    star.disabled=!valid;
    const replace=button("Bench",()=>prompt("Start "+player(reserve)+"?",[
      tag("p",player(r)+" moves to the bench. Check your captain, starting pitcher and superstars before confirming the matchup.")],
      "Swap players",()=>commit(rotateReserve(book,key,i),"Reserve rotated.")));
    replace.disabled=!reserve || !valid || Boolean(book.bowserId && r.playerId===book.bowserId);
    return [order,identity(r,i),pos,armText(r),group("lm-actions",captain,star),replace];
  });
  function armText(r) {
    const hand=book.hands[r.playerId];
    return r.source==null ? "—" : (hand?.bat ? "L" : "R")+" / "+(hand?.field ? "L" : "R");
  }
  function identity(r,i) {
    const b=button(r.source===null ? "Choose…" : player(r),()=>edit(r,i),"lm-player");
    if (r.playerId) b.title=r.playerId;
    return group("sd-info",b,tag("small",r.playerId ? stockCharacters[r.source]+" · "+r.playerId.slice(0,8) : "Open"));
  }
  page.append(group("sd-entry",table(["Bat","Player","Field","B / T","Captain · Star","Reserve"],rows)));
  page.append(group("lm-row sd-reserve",tag("b","On the bench"),reserve ? identity(reserve,9) :
    button("Add reserve",()=>edit(null,9)),tag("small",reserve ? armText(reserve) : "Ten players required")));
  page.append(tag("small","Select a player to edit their name, number or hands. Bat moves the player in the order. Field swaps positions. C sets the captain. ★ sets a Superstar. The numbers here are labels. Paint them into your artwork for the game."));
}
