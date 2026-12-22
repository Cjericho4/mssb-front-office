import {club,closeTrades,executeTrade,proposeTrade,vetoTrade} from "./league-book.mjs";
import {roster} from "./league-transactions.mjs";

export function drawTrades({book,page,button,prompt,field,picker,group,tag,table,crest,player,option,commit}) {
  const root=group("st-trades");
  page.append(root);
  const heading=group("lm-row",tag("h2","Trades"));
  root.append(heading);
  if (!book.allStar || !book.locked) {
    root.append(tag("p",book.allStar ? "Complete each ten-player roster and lock the draft to open trades." :
      "Select Trade on a player’s row in Clubs. Trade agreements are available in All-Star seasons."));
    return;
  }
  const pending=book.proposals.filter(p=>p.status==="pending");
  const players=new Map(book.teams.flatMap(t=>roster(book,t).map(r=>[r.playerId,r])));
  const info=id=>club(book,id).league;
  const short=id=>info(id).abbreviation;
  const label=id=>player(players.get(id))+" · "+id.slice(0,8);
  const venue=v=>v.kind==="flex" ? "Flex stadium" : (v.kind==="wild" ? "Wild Card · " : "Stadium · ")+v.stadium;
  const summary=moves=>table(["From","Player or stadium","To"],moves.map(m=>[
    short(m.from),m.stadium ? venue({kind:m.kind,stadium:m.choice}) : label(m.playerId),short(m.to)
  ]));
  const notice=moves=>{
    const affected=new Set(moves.map(m=>m.from));
    const frozen=book.games.filter(g=>g.lineup && !g.result && (affected.has(g.away) || affected.has(g.home)));
    if (!frozen.length) return [];
    return [tag("p","Saved lineups stay unchanged for "+frozen.map(g=>
      short(g.away)+" at "+short(g.home)+" ("+g.round+")").join(", ")+
      ". Keep the original lineup for games already played. Review unplayed games before export.","st-alert")];
  };
  const review=(proposal,action)=>{
    const {id,moves}=proposal;
    const proposing=action==="Propose", veto=action==="Veto";
    const details=[summary(moves)];
    if (!veto) details.push(...notice(moves));
    details.push(tag("p",proposing ?
      "Save a pending agreement locally. Rosters stay unchanged until you execute the trade." :
      veto ? "Veto this agreement and keep the current rosters." :
      "Confirm all clubs agreed. Update all clubs together. Check captains and superstars before the next game."));
    prompt(action+" trade?",details,action+" trade",()=>{
      if (proposing) return commit(proposeTrade(book,moves),"Agreement saved. Execute it when all clubs agree.");
      if (veto) return commit(vetoTrade(book,id),"Trade vetoed. No rosters changed.");
      return commit(executeTrade(book,id),"Trade complete. Check affected lineups before play.");
    });
  };
  const status=group("lm-actions",tag("span",book.tradesClosed ? "Deadline passed" : "Trades open","st-pill"));
  if (!book.tradesClosed) status.append(button("Close trades",()=>prompt("Close trades for the season?",[
    tag("p","This closes the trade window permanently for this copy. Back up the season first."),
    tag("p",pending.length+" pending agreements will be blocked. You can still veto them.")
  ],"Close trades",()=>commit(closeTrades(book),"Trade deadline recorded."))));
  heading.append(status);
  if (pending.length) {
    root.append(tag("h3","Pending agreements · "+pending.length));
    for (const p of pending) {
      const actions=group("lm-actions",button("Veto",()=>review(p,"Veto")));
      if (!book.tradesClosed) actions.append(button("Review and execute",()=>review(p,"Execute"),"lm-primary"));
      root.append(group("st-agreement",summary(p.moves),actions));
    }
  }

  function builder() {
    const draft=group("st-draft");
    const cards=group("st-cards");
    const slots=book.teams.slice(0,2).map(t=>({id:t.league.teamId,offers:[]}));
    const available=()=>book.teams.filter(t=>!slots.some(s=>s.id===t.league.teamId));
    const add=button("Add club",()=>{
      const slot={id:available()[0].league.teamId,offers:[]};
      slots.push(slot);
      render(slot);
    });
    const balance=tag("small");
    balance.setAttribute("role","status");
    const submit=button("Review proposal",()=>{
      const moves=slots.flatMap(s=>s.offers.map(({asset,target})=>({
        from:s.id,to:target.id,...(asset==="stadium" ? {stadium:true} : {playerId:asset})
      })));
      const next=proposeTrade(book,moves);
      review(next.proposals.at(-1),"Propose");
    },"lm-primary");
    function update() {
      const offers=slots.flatMap(s=>s.offers);
      const changes=slots.flatMap(s=>{
        const inbound=offers.filter(o=>o.target===s);
        const result=[];
        for (const kind of ["players","stadiums"]) {
          const count=list=>list.filter(o=>(o.asset==="stadium")===(kind==="stadiums")).length;
          const delta=count(inbound)-count(s.offers);
          if (delta) result.push(short(s.id)+" "+(delta>0?"+":"")+delta+" "+kind);
        }
        return result;
      });
      const incomplete=offers.some(o=>!o.asset || !o.target);
      balance.textContent=incomplete ? "Choose each player or stadium and destination." :
        changes.length ? changes.join("  ·  ") : "Balanced · "+offers.length+" items";
      submit.disabled=incomplete || changes.length>0;
    }
    function render(focus,offerFocus) {
      cards.replaceChildren();
      add.disabled=!available().length;
      let selected;
      for (const slot of slots) {
        const {id,offers}=slot;
        const team=club(book,id);
        const choose=picker([team,...available()].map(option),id);
        choose.onchange=()=>{
          slot.id=choose.value;
          slot.offers=[];
          render(slot);
        };
        const head=group("lm-pair st-team",crest(info(id)),field("Sending club",choose));
        if (slot===focus) selected=choose;
        if (slots.length>2) head.append(button("Remove club",()=>{
          slots.splice(slots.indexOf(slot),1);
          for (const s of slots) {
            for (const o of s.offers) if (slots.length===2 || o.target===slot) o.target=slots.length===2 ? slots.find(x=>x!==s) : null;
          }
          render(slots[0]);
        }));
        const card=group("st-card",head);
        const items=roster(book,team).map((r,i)=>[r.playerId,
          (i===9 ? "Reserve" : "Spot "+(i+1))+" · "+label(r.playerId)]);
        if (book.venues[id]) items.push(["stadium",venue(book.venues[id])]);
        if (!offers.length) offers.push({asset:"",target:slots.length===2 ? slots.find(s=>s!==slot) : null});
        for (const o of offers) {
          const asset=picker([["","Select player or stadium"],...items.filter(([v])=>
            !offers.some(other=>other!==o && other.asset===v))],o.asset);
          asset.onchange=()=>{ o.asset=asset.value; render(slot,o); };
          if (o===offerFocus) selected=asset;
          const row=group("st-offer",field("Sends",asset));
          if (slots.length>2) {
            const target=picker([["","Select club"],...slots.filter(s=>s!==slot).map(s=>[s.id,short(s.id)])],o.target?.id ?? "");
            target.onchange=()=>{ o.target=slots.find(s=>s.id===target.value); update(); };
            row.append(field("To",target));
          } else row.append(tag("strong","→ "+short(o.target.id)));
          if (offers.length>1) {
            const remove=button("×",()=>{ offers.splice(offers.indexOf(o),1); render(slot); });
            remove.setAttribute("aria-label","Remove item from "+short(id));
            row.append(remove);
          }
          card.append(row);
        }
        const more=button("Add another item",()=>{
          const o={asset:"",target:slots.length===2 ? slots.find(s=>s!==slot) : null};
          offers.push(o);
          render(slot,o);
        });
        more.disabled=offers.length>=items.length;
        card.append(more);
        cards.append(card);
      }
      update();
      selected?.focus();
    }
    draft.append(group("lm-row",tag("h3","New agreement"),add),
      tag("p","Each club must receive as many players and stadiums as it sends."),cards,
      group("lm-row",balance,submit));
    render();
    return draft;
  }
  if (!book.tradesClosed) root.append(builder());
  const history=book.proposals.filter(p=>p.status!=="pending").reverse();
  if (history.length) {
    root.append(tag("h3","Trade history"));
    for (const p of history) {
      const details=tag("details","","st-history");
      details.append(tag("summary",(p.status==="executed" ? "Executed" : "Vetoed")+" · "+
        [...new Set(p.moves.map(m=>short(m.from)))].join(" / ")),summary(p.moves));
      root.append(details);
    }
  } else if (book.tradesClosed) root.append(tag("p","No executed or vetoed trades."));
}
