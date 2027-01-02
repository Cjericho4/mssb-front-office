// Shows one season. Everything that comes from the season is added as text, never as HTML.
const api="/api/v1/seasons";
const fieldNames=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const handNames=["Right","Left"];
const main=document.getElementById("main");

/** Makes an element. Strings become text. A name starting with "on" adds a listener. */
function el(name,props={},...children) {
  const [tag,...classes]=name.split(".");
  const node=document.createElement(tag);
  if (classes.length) node.className=classes.join(" ");
  for (const [key,value] of Object.entries(props ?? {})) {
    if (value===undefined || value===null || value===false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2),value);
    else node.setAttribute(key,value===true ? "" : value);
  }
  node.append(...children.flat().filter(c=>c!==null && c!==undefined && c!==false).map(c=>c instanceof Node ? c : String(c)));
  return node;
}
const name=text=>el("bdi",{},text);
const many=(n,one,more)=>n+" "+(n===1 ? one : more);

// Black or white letters, whichever reads better on the club's color.
function ink(hex) {
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b>.179 ? "#000" : "#fff";
}
function crest(club) {
  const node=el("span.crest",{"aria-hidden":"true"},club.code);
  node.style.setProperty("--crest",club.primary);
  node.style.setProperty("--crest-2",club.secondary);
  node.style.setProperty("--crest-ink",ink(club.primary));
  return node;
}

const context={season:null,clubs:new Map()};
const link=(kind,id)=>"/s/"+context.season+(kind ? "/"+kind+"/"+id : "");
function clubLink(id) {
  const club=context.clubs.get(id);
  return club ? el("span.who",{},crest(club),el("a",{href:link("club",id)},name(club.name))) : "No club";
}
// Only the short code is drawn. The full name is there for screen readers and as a tooltip.
function codeLink(id) {
  const club=context.clubs.get(id);
  return el("a",{href:link("club",id),title:club.name},crest(club),el("span.hidden",{},club.name));
}
const playerLink=p=>el("a",{href:link("player",p.id)},p.number ? "#"+p.number+" " : "",name(p.name));

/** columns: {head, title, cell(row,index), num, value(row)} A column with value() can be sorted. */
function table(caption,columns,rows,{limit,sorted}={}) {
  let order=sorted ?? null, shown=limit ?? Infinity, list=rows;
  const body=el("tbody"), heads=[];
  const more=el("button.more",{type:"button",onclick:()=>{ shown=Infinity; draw(); }});
  function draw() {
    body.replaceChildren(...list.slice(0,shown).map((row,i)=>el("tr",{},columns.map((c,n)=>
      el(n===0 ? "th.stick" : c.num ? "td.num" : "td",n===0 ? {scope:"row"} : {},c.cell(row,i))))));
    if (!list.length) body.append(el("tr",{},el("td",{colspan:columns.length},"Nobody fits this search.")));
    more.hidden=list.length<=shown;
    more.textContent="Show all "+list.length;
    heads.forEach((th,n)=>order?.column===n ? th.setAttribute("aria-sort",order.down ? "descending" : "ascending") : th.removeAttribute("aria-sort"));
  }
  function sort(n) {
    const value=columns[n].value;
    order={column:n,down:order?.column===n ? !order.down : typeof value(rows[0])==="number"};
    const compare=(a,b)=>typeof a==="number" ? a-b : a.localeCompare(b);
    rows=[...rows].sort((a,b)=>(order.down ? -1 : 1)*compare(value(a),value(b)));
    apply();
  }
  let keep=()=>true;
  function apply() { list=rows.filter(keep); draw(); }
  columns.forEach((c,n)=>{
    const words=c.title ? el("abbr",{title:c.title},c.head) : c.head;
    heads.push(el(n===0 ? "th.stick" : c.num ? "th.num" : "th",{scope:"col"},
      c.value && rows.length ? el("button",{type:"button",title:c.title,onclick:()=>sort(n)},c.head) : words));
  });
  draw();
  const node=el("div",{},el("div.scroll",{role:"region","aria-label":caption,tabindex:"0"},
    el("table",{},el("caption",{},caption),el("thead",{},el("tr",{},heads)),body)),more);
  return {node,filter(test) { keep=test; apply(); }};
}

const average=r=>r.ab ? r.hits/r.ab : 0;
const averageText=r=>r.ab ? average(r).toFixed(3).replace(/^0/,"") : "–";
const innings=outs=>Math.floor(outs/3)+"."+outs%3;
const statColumns=(pick,games=true)=>[
  ...(games ? [["G","Games",r=>r.games]] : []),
  ["AB","At bats",r=>r.ab],["H","Hits",r=>r.hits],["HR","Home runs",r=>r.hr],["RBI","Runs batted in",r=>r.rbi],["BB","Walks",r=>r.walks],
  ["AVG","Batting average",average,averageText],["IP","Innings pitched",r=>r.outs,r=>r.outs ? innings(r.outs) : "–"],["K","Strikeouts as pitcher",r=>r.strikeouts,r=>r.outs || r.strikeouts ? r.strikeouts : "–"]
].map(([head,title,value,show=value])=>({head,title,num:true,value:r=>value(pick(r)),cell:r=>show(pick(r))}));
const legend=()=>el("p.small",{},"G games, AB at bats, H hits, HR home runs, RBI runs batted in, BB walks, AVG batting average, IP innings pitched, K strikeouts as pitcher.");

function gameCard(g) {
  const side=id=>{
    const club=context.clubs.get(id), own=id===g.away ? g.result?.away : g.result?.home, other=id===g.away ? g.result?.home : g.result?.away;
    return el("div.side"+(own>other ? ".won" : ""),{},
      el("span.who",{},crest(club),el("a",{href:link("club",id)},name(club.name))),
      g.result ? el("span.tile",{},own) : el("span.small",{},id===g.home ? "home" : "away"));
  };
  return el("li.game",{},el("div.small",{},name(g.round),el("span",{},g.result?.stadium ?? (g.result ? "Final" : "Not played"))),side(g.away),side(g.home));
}
const cards=games=>el("ul.games",{},games.map(gameCard));

function weeks(games) {
  const groups=new Map();
  for (const g of games) {
    const title=g.playoff ? "Playoffs" : g.week===undefined ? "Games" : g.week==="Floating" ? "Floating series" : "Week "+g.week;
    if (!groups.has(title)) groups.set(title,[]);
    groups.get(title).push(g);
  }
  const next=[...groups.values()].find(list=>list.some(g=>!g.result));
  return [...groups].map(([title,list])=>el("details",{open:list===next},
    el("summary",{},title,el("span",{},list.filter(g=>g.result).length+" of "+list.length+" played")),cards(list)));
}

function tradeList(trades) {
  return el("ul.trades",{},trades.map(moves=>el("li",{},moves.map(m=>el("div",{},
    m.stadium ? "Stadium" : el("a",{href:link("player",m.player)},name(m.name)),
    " from ",name(context.clubs.get(m.from).name)," to ",name(context.clubs.get(m.to).name))))));
}

const date=text=>new Intl.DateTimeFormat("en",{dateStyle:"long",timeStyle:"short"}).format(new Date(text));
const section=(id,title,...rest)=>[el("h2",{id},title),...rest];
const facts=pairs=>el("dl.facts",{},pairs.map(([label,value])=>el("div",{},el("dt",{},label),el("dd",{},value))));
const record=r=>r.wins+"–"+r.losses+(r.ties ? "–"+r.ties : "");

function leaguePage(data) {
  const played=data.games.filter(g=>g.result), open=data.games.filter(g=>!g.result);
  const {rule,rows}=data.standings;
  const standings=table("Standings",[
    {head:"Club",cell:r=>clubLink(r.club)},
    {head:"Rank",num:true,cell:r=>(r.tied ? "T" : "")+r.rank},
    {head:"W",title:"Wins",num:true,cell:r=>el("span.tile",{},r.wins)},
    {head:"L",title:"Losses",num:true,cell:r=>el("span.tile",{},r.losses)},
    ...(rows.some(r=>r.ties) ? [{head:"T",title:"Ties",num:true,cell:r=>el("span.tile",{},r.ties)}] : []),
    {head:"Diff",title:"Run differential",num:true,cell:r=>r.differential>0 ? "+"+r.differential : r.differential},
    ...(rule==="series" ? [{head:"H2H",title:"Wins against clubs with the same number of wins",num:true,cell:r=>r.headToHead ?? "–"}] : []),
    {head:"Runs",num:true,cell:r=>r.runs},{head:"Allowed",num:true,cell:r=>r.allowed}
  ],rows);
  const players=table("Player stats",[
    {head:"Player",value:r=>r.name,cell:playerLink},
    {head:"Character",value:r=>r.charName ?? "",cell:r=>r.charName ?? "–"},
    {head:"Club",value:r=>context.clubs.get(r.club)?.code ?? "",cell:r=>r.club ? codeLink(r.club) : "–"},
    ...statColumns(r=>r)
  ],data.players,{limit:15});
  const search=el("input",{type:"search",autocomplete:"off",oninput:e=>{
    const want=e.target.value.trim().toLowerCase();
    players.filter(r=>[r.name,r.charName ?? "",r.number,context.clubs.get(r.club)?.name ?? ""].some(x=>x.toLowerCase().includes(want)));
  }});
  menu([["#standings","Standings"],["#schedule","Schedule"],["#players","Players"],...(data.trades.length ? [["#trades","Trades"]] : [])]);
  return [
    el("h1",{},name(data.season.name)),
    el("p.note",{},played.length+" of "+many(data.games.length,"game","games")+" played. Updated "+date(data.publishedAt)+"."),
    ...section("standings","Standings",standings.node,
      el("p.small",{},rule==="series" ? "Ranked by wins, then wins against the tied clubs, then run differential with at most ten runs per game. T means tied. Playoff games do not count here."
        : "Ranked by wins, then by fewest losses.")),
    ...(played.length ? section("results","Latest results",cards(played.slice(-6).reverse())) : []),
    ...section("schedule","Schedule",...(data.games.length ? weeks(data.games) : [el("p.note",{},"No games are scheduled yet.")]),
      ...(open.length ? [] : [el("p.small",{},"Every scheduled game has been played.")])),
    ...section("players","Players",el("div.tools",{},el("label",{},"Find a player, character or club",search)),players.node,legend()),
    ...(data.trades.length ? section("trades","Trades",tradeList(data.trades)) : []),
    ...section("join","For players",facts([["Project Rio version",data.rio.version ?? "Ask the organizer"],["Rio game mode",data.rio.tag_set_id ?? "Ask the organizer"]]))
  ];
}

/** The address for "My league" in Front Office. */
function joinLine(club) {
  const address=location.origin+link("club",club.id);
  const copy=el("button",{type:"button",onclick:async()=>{
    try {
      await navigator.clipboard.writeText(address);
      copy.textContent="Copied";
    } catch { copy.textContent="Select it and copy it yourself"; }
  }},"Copy");
  return el("p.join",{},"Play in this league? Copy this address into Front Office → My league. ",el("code",{},address)," ",copy);
}

function clubPage(data) {
  const {club,standing}=data;
  const who=p=>el("span",{},playerLink(p),p.captain ? el("span.mark",{title:"Captain"}," C") : "",p.superstar ? el("span.mark",{title:"Superstar"}," ★") : "");
  const people=[...data.lineup.filter(Boolean),...(data.bench ? [data.bench] : [])];
  const roster=table("Roster of "+club.name,[
    {head:"Player",cell:who},
    {head:"Bats",title:"Place in the batting order",num:true,cell:p=>p.battingOrder===undefined ? "Bench" : p.battingOrder+1},
    {head:"Field",cell:p=>fieldNames[p.fieldingPos] ?? "–"},
    {head:"Character",cell:p=>p.charName},
    {head:"B/T",title:"Batting hand and throwing hand",cell:p=>handNames[p.battingHand][0]+"/"+handNames[p.fieldingHand][0]},
    ...statColumns(p=>p.stats)
  ],people);
  const stadium=!club.stadium ? null : club.stadium.kind==="flex" ? "Chosen for each game" : club.stadium.name;
  menu([["/s/"+context.season,"Season"],["#roster","Roster"],["#games","Games"]]);
  return [
    el("div.title",{},crest(club),el("h1",{},name(club.name))),
    facts([["Rank",(standing.tied ? "T" : "")+standing.rank],["Record",record(standing)],["Runs",standing.runs+" : "+standing.allowed],
      ...(stadium ? [["Stadium",stadium]] : []),...(club.rioName ? [["Rio user",name(club.rioName)]] : [])]),
    joinLine(club),
    ...section("roster","Roster",roster.node,
      el("p.small",{},"The stats are for this club only. C is the captain, ★ a Superstar. ",
        el("a",{href:api+"/"+context.season+"/rosters/"+club.id+".json",download:club.code+" roster.json"},"Save the roster file for Rio"),".")),
    ...(data.former.length ? section("former","Played here before",table("Former players of "+club.name,[
      {head:"Player",cell:playerLink},{head:"Character",cell:p=>p.charName ?? "–"},{head:"Now with",cell:p=>clubLink(p.club)},...statColumns(p=>p.stats)],data.former).node) : []),
    ...section("games","Games",...(data.games.length ? weeks(data.games) : [el("p.note",{},"No games are scheduled yet.")])),
    ...(data.trades.length ? section("trades","Trades",tradeList(data.trades)) : [])
  ];
}

function playerPage(data) {
  const p=data.player, t=data.totals;
  const log=table("Games of "+p.name,[
    {head:"Game",cell:r=>name(r.round)},
    {head:"Club",cell:r=>codeLink(r.club)},
    {head:"Against",cell:r=>el("span.who",{},codeLink(r.opponent),r.home ? "" : "away")},
    {head:"Score",cell:r=>el("span",{},el(r.runs>r.allowed ? "b.mark" : "b",{},r.runs===r.allowed ? "T" : r.runs>r.allowed ? "W" : "L")," "+r.runs+"–"+r.allowed)},
    ...statColumns(r=>r,false)
  ],data.log);
  menu([["/s/"+context.season,"Season"],["#totals","Totals"],["#log","Games"]]);
  return [
    el("h1",{},p.number ? "#"+p.number+" " : "",name(p.name)),
    el("p",{},p.charName ?? "Character unknown"," · ",p.club ? clubLink(p.club) : "No longer in the league",
      p.battingHand===null ? "" : " · Bats "+handNames[p.battingHand].toLowerCase()+", throws "+handNames[p.fieldingHand].toLowerCase()),
    facts([["Games",t.games],["Average",averageText(t)],["Hits",t.hits],["Home runs",t.hr],["Runs batted in",t.rbi],
      ...(t.outs ? [["Innings pitched",innings(t.outs)],["Strikeouts",t.strikeouts]] : [])]),
    ...(data.byClub.length ? [...section("totals","By club",table("Stats by club",[{head:"Club",cell:r=>clubLink(r.club)},...statColumns(r=>r)],data.byClub).node),
      ...section("log","Game by game",log.node,legend())] : [el("p.note",{},"No league game yet.")]),
    ...(data.trades.length ? section("trades","Trades",tradeList(data.trades)) : []),
    el("p.small",{},"Player ID ",el("code",{},p.id),". It stays the same after a trade, a new number or a new name.")
  ];
}

const menu=items=>document.getElementById("nav").replaceChildren(...items.map(([href,text])=>el("a",{href},text)));

function message(title,...lines) {
  document.title=title;
  main.replaceChildren(el("h1",{},title),...lines.map(line=>el("p",{},line)));
}

async function footer(data) {
  const base=api+"/"+context.season, foot=document.getElementById("foot");
  const others=(await fetch(api).then(r=>r.json()).catch(()=>({}))).seasons ?? [];
  foot.replaceChildren(
    ...(others.length>1 ? [el("p",{},"Seasons: ",others.flatMap((s,i)=>[i ? ", " : "",s.id===context.season ? name(s.name) : el("a",{href:"/s/"+s.id},name(s.name))]))] : []),
    el("p",{},"Version "+data.version+", published from Front Office. Data for other programs: ",
      el("a",{href:base},"season"),", ",el("a",{href:base+"/manifest"},"manifest"),", ",el("a",{href:base+"/data"},"full copy"),"."),
    el("p",{},"A fan-run league. Not affiliated with Nintendo, Namco or Project Rio."));
}

const themeButton=document.getElementById("theme");
function showTheme() {
  const light=document.documentElement.dataset.theme==="light";
  themeButton.textContent=light ? "Dark" : "Light";
  themeButton.setAttribute("aria-label","Switch to the "+(light ? "dark" : "light")+" colors");
}
themeButton.addEventListener("click",()=>{
  const light=document.documentElement.dataset.theme!=="light";
  if (light) document.documentElement.dataset.theme="light"; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("theme",light ? "light" : "dark"); } catch { /* Not remembered. */ }
  showTheme();
});
showTheme();

async function start() {
  const id="[0-9a-f-]{36}";
  const route=new RegExp("^/(?:s/("+id+")(?:/(club|player)/("+id+"))?/?)?$").exec(location.pathname);
  if (!route) return message("This page does not exist","Start again from the front page.");
  const [,season="current",kind,key]=route;
  const response=await fetch(api+"/"+season+(kind ? "/"+kind+"s/"+key : ""));
  if (response.status===404) return season==="current"
    ? message("No season yet","The organizer has not published a season. The setup guide explains the last step: publishing.")
    : message("This page does not exist","The season, club or player is not on this website. It may have been removed.");
  if (!response.ok) return message("The website is not available","Its database did not answer. Free websites also pause when they reach their limit for the day, and come back at midnight UTC.");
  const data=await response.json();
  context.season=data.season.id;
  for (const club of data.clubs) context.clubs.set(club.id,club);
  const brand=document.getElementById("brand");
  brand.textContent=data.season.name;
  brand.href=link();
  const page=kind==="club" ? clubPage(data) : kind==="player" ? playerPage(data) : leaguePage(data);
  document.title=(kind==="club" ? data.club.name+" · " : kind==="player" ? data.player.name+" · " : "")+data.season.name;
  main.replaceChildren(...page);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  await footer(data);
}
start().catch(e=>{
  console.error(e);
  message("Something went wrong","Load the page again. If it stays like this, tell the organizer.");
}).finally(()=>main.removeAttribute("aria-busy"));
