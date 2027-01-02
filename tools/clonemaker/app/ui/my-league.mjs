// "My league": the screen of a player who joined somebody else's league.
import {crest,field,group,input,picker,table,tag} from "./league-manager.mjs";
import {joinLeague,leaveLeague,listLeagues,lookUpLeague,refreshLeague,seasonLink} from "./joined-league.mjs";
import {gameRosters,nextGame} from "./next-game.mjs";
import {positions} from "./rio-roster.mjs";
import {setupCheck} from "./setup-check.mjs";
import {stockCharacters} from "./stock-hud.mjs";

const maxAge=15*60*1000;
const when=time=>new Date(time).toLocaleString("en",{dateStyle:"medium",timeStyle:"short"});
const clubCrest=c=>crest({abbreviation:c.code,primaryColor:c.primary,secondaryColor:c.secondary});

export async function openMyLeague({invoke}) {
  const dialog=tag("dialog","","league-manager my-league");
  dialog.setAttribute("aria-label","My league");
  const note=tag("p","","lm-note");
  note.setAttribute("role","status");
  const form=tag("form","","lm-form");
  const rail=group("lm-rail"), page=group("lm-page"), panel=group("lm-panel",form,note,page);
  // The top of a league's page. An update in the background redraws only this if nothing else is new.
  const head=group("ml-head"), close=button("Close");
  let leagues=[], shown=null, busy=false, reading=false;
  // Reading the website can be slow and nothing is lost if the player leaves. Other steps have to end first.
  const mayClose=()=>!busy || reading;
  close.onclick=()=>mayClose() ? dialog.close() : message("Finish or stop the step that is running first.");
  const updating=new Set();

  function message(text="",error=false) {
    note.textContent=text;
    note.classList.toggle("lm-error",error);
    if (error) note.scrollIntoView({block:"nearest"});
  }
  async function act(fn) {
    if (busy) return;
    busy=true;
    message();
    dialog.setAttribute("aria-busy","true");
    try { await fn(); }
    catch (e) { message(e?.message || String(e),true); }
    finally { busy=false; dialog.removeAttribute("aria-busy"); }
  }
  /** For steps that wait for the website. */
  const online=fn=>async()=>{
    reading=true;
    try { await fn(); }
    finally { reading=false; }
  };
  function button(text,fn,cls="") {
    const b=tag("button",text,cls);
    b.type="button";
    b.onclick=()=>act(fn);
    return b;
  }
  function prompt(title,fields,action,fn) {
    const submit=tag("button",action,"lm-primary");
    submit.type="submit";
    form.replaceChildren(tag("h3",title),...fields,group("lm-actions",submit,button("Cancel",()=>form.replaceChildren())));
    form.onsubmit=e=>{ e.preventDefault(); act(fn); };
    panel.scrollTop=0;
    requestAnimationFrame(()=>form.querySelector("input,select,button")?.focus());
  }
  const ctx={tag,group,table,field,picker,input,button,crest,form,panel,dialog,page,act,message,prompt,draw:()=>draw(),invoke};

  const find=id=>leagues.find(l=>l.id===id);
  const ownClub=league=>league.season.clubs.find(c=>c.id===league.clubId);
  async function reload() { leagues=await listLeagues(); }

  async function update(id) {
    if (updating.has(id)) return;
    updating.add(id);
    if (shown===id) drawHead();
    const before=find(id);
    try {
      await refreshLeague(id);
      await reload();
    } finally {
      updating.delete(id);
      const after=find(id);
      if (shown===id && after) {
        drawHead();
        // Somebody may be in the middle of a step on this page.
        while (busy) await new Promise(done=>setTimeout(done,100));
        if (shown!==id) return;
        if (after.season.version===before.season.version && after.season.publishedAt===before.season.publishedAt) return;
        draw(form.childElementCount>0);
      }
    }
  }
  async function refresh() {
    const id=shown, before=find(id).news?.since;
    message();
    await update(id);
    const league=find(id);
    if (shown!==id || !league || league.stale) return;
    message(league.news && league.news.since!==before ? "Updated. You see below what is new." : "Updated. Nothing is new for your club.");
  }
  const failed=e=>message(e?.message || String(e),true);

  function show(id) {
    shown=id;
    draw();
    panel.scrollTop=0;
    const league=find(id);
    // In the background. If it fails, the saved copy stays on the screen with a note.
    if (league && Date.now()-league.fetchedAt>maxAge) update(id).catch(failed);
  }

  function joinForm() {
    const link=input("",4000);
    link.placeholder="https://my-league.example.workers.dev";
    link.spellcheck=false;
    const box=tag("form","","ml-join");
    const go=tag("button","Find my league","lm-primary");
    go.type="submit";
    box.append(field("Address of your league's website",link),go);
    box.onsubmit=e=>{ e.preventDefault(); act(online(()=>choose(link.value))); };
    requestAnimationFrame(()=>link.focus());
    return box;
  }
  function drawJoin() {
    shown=null;
    drawRail();
    form.replaceChildren();
    page.replaceChildren(group("sd-welcome",tag("h2","Join your league"),
      tag("p","Your organizer has a website for the league. Open your club's page there, copy the address and paste it here."),joinForm()),
      tag("p","Front Office only reads from the website. It sends nothing about you, and it never changes anything there."));
  }

  async function choose(link) {
    const found=await lookUpLeague(link);
    const saved=find(found.id);
    shown=null;
    drawRail();
    form.replaceChildren();
    let picked=found.clubId ?? saved?.clubId ?? null;
    const cards=group("lm-clubs"), actions=group("lm-actions");
    function drawChoice() {
      cards.replaceChildren(...found.season.clubs.map(c=>{
        const card=button("",()=>{ picked=c.id; drawChoice(); },"lm-club");
        card.setAttribute("aria-pressed",String(c.id===picked));
        card.append(clubCrest(c),group("lm-cardtext",tag("strong",c.name)));
        return card;
      }));
      const club=found.season.clubs.find(c=>c.id===picked);
      const join=button(club ? "Join with "+club.name : "Join",online(async()=>{
        const league=await joinLeague(seasonLink(found.site,found.id),picked);
        await reload();
        show(league.id);
        message("You joined "+league.season.season.name+".");
      }),"lm-primary");
      join.disabled=!club;
      actions.replaceChildren(join,button("Back",()=>saved ? show(saved.id) : drawJoin()));
    }
    drawChoice();
    page.replaceChildren(tag("small",new URL(found.site).host),tag("h2",found.season.season.name),...newerSeason(found),
      ...(found.season.clubs.length ? [tag("p","Which club is yours?"),cards] : [tag("p","This season has no clubs yet. Ask your organizer, and try again later.")]),actions);
    panel.scrollTop=0;
  }

  function newerSeason({site,newer,season}) {
    if (!newer) return [];
    return [group("st-alert ml-alert",tag("span",season.season.name+" is not the newest season. The website also has "+newer.name+"."),
      button("Look at "+newer.name,online(()=>choose(seasonLink(site,newer.id)))))];
  }

  function leave(league) {
    const name=league.season.season.name;
    prompt("Leave "+name+"?",[tag("p","This removes the league from this computer. Nothing changes on the website. You can join again with the same address.")],
      "Leave league",async()=>{
        await leaveLeague(league.id);
        await reload();
        if (leagues.length) show(leagues[0].id);
        else drawJoin();
        message("You left "+name+".");
      });
  }

  function drawHead() {
    const league=find(shown), club=ownClub(league), now=updating.has(shown);
    const again=button(now ? "Updating…" : "Refresh");
    // Not with act(): everything else stays usable while a slow website answers.
    again.onclick=()=>refresh().catch(failed);
    again.disabled=now;
    head.replaceChildren(group("lm-row",group("lm-pair",clubCrest(club),group("sd-info",tag("h2",club.name),tag("span",league.season.season.name),
      tag("small","Updated "+when(league.fetchedAt)))),
      group("lm-actions",again,button("Open website",()=>invoke("open_league_site",{site:league.site,season:league.id,club:league.clubId})),
        button("Change club",online(()=>choose(seasonLink(league.site,league.id)))),button("Leave",()=>leave(league)))),
      ...(league.stale && !now ? [tag("p","Could not update. "+league.problem+" You see the copy from "+when(league.fetchedAt)+".","st-alert")] : []),
      ...newerSeason(league));
  }

  function news({news}) {
    if (!news) return [];
    const list=tag("ul");
    list.append(...news.lines.map(line=>tag("li",line)));
    return [group("lm-schedule ml-news",tag("h3","New since "+when(news.since)),list)];
  }

  function standings({season,clubId}) {
    const clubs=new Map(season.clubs.map(c=>[c.id,c])), {rows}=season.standings, ties=rows.some(r=>r.ties);
    const node=table(["","Club","W","L",...(ties ? ["T"] : []),"Diff"],rows.map(r=>[(r.tied ? "T" : "")+r.rank,
      tag(r.club===clubId ? "strong" : "span",clubs.get(r.club).name),r.wins,r.losses,...(ties ? [r.ties] : []),
      (r.differential>0 ? "+" : "")+r.differential]));
    node.querySelectorAll("tbody tr").forEach((tr,i)=>tr.classList.toggle("ml-own",rows[i].club===clubId));
    return group("sd-detail",tag("h3","Standings"),node);
  }
  function roster({clubs,clubId}) {
    const {lineup,bench}=clubs[clubId];
    const row=(p,spot,pos)=>[spot,tag("b",p.number || "—","lm-number"),p.name+(p.captain ? " · C" : "")+(p.superstar ? " ★" : ""),stockCharacters[p.charId],pos];
    const rows=lineup.flatMap((p,i)=>p ? [row(p,i+1,positions[p.fieldingPos])] : []);
    if (bench) rows.push(row(bench,"","Bench"));
    return group("sd-detail",tag("h3","Your roster"),rows.length ? table(["","No.","Player","Character","Field"],rows) : tag("p","Your club has no players yet."),
      ...(rows.length ? [tag("small","In batting order. C is the captain, ★ a Superstar.")] : []));
  }

  function drawRail() {
    rail.replaceChildren(...leagues.map(league=>{
      const b=button("",()=>show(league.id),"lm-nav");
      b.append(group("lm-cardtext",tag("span",league.season.season.name),tag("small",ownClub(league).name)));
      b.setAttribute("aria-pressed",String(shown===league.id));
      return b;
    }),button(leagues.length ? "Join another league" : "Join a league",drawJoin));
  }
  function draw(keepForm=false) {
    const league=find(shown);
    if (!league) return drawJoin();
    drawRail();
    if (!keepForm) form.replaceChildren();
    drawHead();
    page.replaceChildren(head,...news(league),setupCheck({...ctx,gameRosters:()=>gameRosters(league)},league),nextGame(ctx,league),
      group("sd-pair",standings(league),roster(league)));
  }

  dialog.append(group("lm-header",tag("strong","My league"),tag("span","Saved on this device"),close),
    group("lm-main",rail,panel));
  dialog.oncancel=e=>{ if (!mayClose()) e.preventDefault(); };
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  await act(async()=>{
    await reload();
    if (leagues.length) show(leagues.reduce((a,b)=>b.joinedAt>a.joinedAt ? b : a).id);
    else drawJoin();
  });
}
