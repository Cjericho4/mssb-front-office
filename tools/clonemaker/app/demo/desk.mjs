import {previewAtBat} from "./preview.mjs";
import {sampleSeason,changePlayer,makeLineup,saveSnapshot,currentLineup} from "../ui/season-match.mjs";
import {proposeTrade,executeTrade,rotateReserve,club} from "../ui/league-book.mjs";
import {roster,stadiumFor} from "../ui/league-transactions.mjs";
import {ensureBootSupported,startingHud,validateStartingHud} from "../ui/stock-hud.mjs";
import {stockCharacters} from "../ui/stock-results.mjs";
import {checkSeriesGame} from "../ui/season-series.mjs";

const desk=document.getElementById("desk");
const positions=["Pitcher","Catcher","First base","Second base","Third base","Shortstop","Left field","Center field","Right field"];
const abbr=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const stages=["Lineups","Both streams","Pilot plan"];
const name=r=>r.label||stockCharacters[r.source];
const teamId=t=>t.league.teamId;
const colors=t=>`--club:${t.league.primaryColor};--trim:${t.league.secondaryColor}`;
const bats=["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","Reserve"];
const records=[[14,39,4],[11,31,2],[7,28,1],[12,40,3],[13,37,1]];
const rootLogo=`<svg width="38" height="38" viewBox="0 0 48 48" aria-hidden="true"><path fill="#f9c858" d="M3 6h42v22L24 46 3 28Z"/><path fill="#123b34" d="M9 11h30v14L24 38 9 25Z"/><path stroke="#f9c858" stroke-width="3.5" fill="none" d="M17 15v10l7 5 7-5V15M24 15v10"/></svg>`;
function clubLogo(i){
 return `<svg width="32" height="32" viewBox="0 0 40 40" aria-hidden="true" fill="currentColor">${i===0?'<path d="M19 1 8 16h5L4 26h6l-7 8h14v5h5v-5h15l-8-8h6l-9-10h5Z"/>':'<path d="M13 9 20 2l7 7Zm2 2h10v6H15Zm0 8h10l3 14H12Z"/><path d="M2 37q4-4 9-1t9 0 9 0 9 0M1 10l10 4M39 10l-10 4" fill="none" stroke="currentColor" stroke-width="3"/>'}</svg>`;
}
function jersey(r,t){
 const main=t.league.primaryColor, accent=t.league.secondaryColor;
 const k='j'+r.number;
 const path="M56 11 31 20Q24 24 20 33L4 63 29 78 39 64 34 135Q80 151 126 135L121 64 131 78 156 63 140 33Q136 24 129 20L104 11Q80 21 56 11Z";
 return `<svg viewBox="0 0 160 151" class="jersey" aria-hidden="true">
 <defs><linearGradient id="${k}" x2="1" y2="0"><stop stop-color="#061921" stop-opacity=".4"/><stop offset=".28" stop-color="#fff" stop-opacity=".04"/><stop offset=".54" stop-color="#fff" stop-opacity=".16"/><stop offset=".78" stop-color="#001e20" stop-opacity="0"/><stop offset="1" stop-opacity=".5"/></linearGradient><pattern id="${k}p" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M4 0v10" stroke="white" opacity=".1"/></pattern></defs>
 <path d="${path}" fill="${main}" stroke="#f6efd5" stroke-width="2"/>
 <path d="${path}" fill="url(#${k}p)"/><path d="${path}" fill="url(#${k})"/>
 <g stroke="${accent}" fill="none"><path stroke-width="5" d="M8 56l25 15M152 56l-25 15M56 11q24 27 48 0"/><path stroke-width="1.7" d="M11 50l25 15M149 50l-25 15M35 129q45 15 90 0M43 18l-5 40m79-40 5 40"/><path d="M52 14q28 30 56 0"/></g>
 <path fill="#000" opacity=".13" d="M40 56l5 54-8 16Zm80 0-6 55 9 14Z"/>
 <text x="80" y="51" font-size="15" font-weight="900" font-family="Arial,sans-serif" text-anchor="middle" letter-spacing="1.1" fill="${accent}">${name(r).toUpperCase()}</text>
 <text x="80" y="113" font-size="63" font-weight="900" font-family="Arial,sans-serif" text-anchor="middle" fill="#fff7de" stroke="${accent}" stroke-width="2" paint-order="stroke">${r.number}</text>
 </svg>`;
}
let preview,book,stories,focus,step,notice,checks,stale,star,history;
function reset(){
 book=sampleSeason();
 stories=new Map(book.teams.flatMap(t=>t.rows.filter(r=>r.source===2)).map((r,i)=>[r.playerId,records[i]]));
 preview=null;
 focus=[...stories.keys()][1];
 step=0; notice="Try trading Cedar. Watch the shirt change while the batting line stays put.";
 history=[]; stale=false; star=false; checks=[null,null];
}
function getPlayer(id=focus){
 for(const [side,t] of book.teams.entries()){
  const rows=roster(book,t);
  const i=rows.findIndex(p=>p.playerId===id);
  if(i>=0) return {t,i,r:rows[i],side};
 }
 throw Error("Select a player on the roster.");
}
function banner(){
 return `<header><div class="wrap top"><div class="brand">${rootLogo}Front Office</div><span class="offline"><i></i> Offline demo</span><button class="reset" data-do="reset">↺ &nbsp;Reset</button></div></header>
 <nav aria-label="Walkthrough"><div class="wrap steps">${stages.map((stage,i)=>`<button data-do="step" data-id="${i}" ${step===i?'aria-current="step"':""}><span>0${i+1}</span>${stage}</button>`).join("")}</div></nav>`;
}
function title(kicker,headline,text){
 return `<div class="intro"><div class="eyebrow">${kicker}</div><h1 tabindex="-1">${headline}</h1><p>${text}</p></div>`;
}
function shelf(){
 return `<section class="stadium" aria-label="Select one of the five DK players">${book.teams.map((t,i)=>{
  const people=roster(book,t).filter(r=>stories.has(r.playerId)).sort((a,b)=>+a.number-+b.number);
  return `<div class="squad" style="${colors(t)};--size:${people.length}"><div class="team">${clubLogo(i)}<b>${t.league.displayName}</b><span>${i?"Home":"Away"}</span></div>
  <div class="shirts">${people.map(r=>`<button data-do="select" data-id="${r.playerId}" aria-pressed="${r.playerId===focus}" aria-label="Select ${name(r)} number ${r.number}">${jersey(r,t)}<strong>${name(r)}</strong><small>${getPlayer(r.playerId).i===9?"Reserve":bats[getPlayer(r.playerId).i]+" · "+abbr[r.pos]}</small></button>`).join("")}</div></div>`;
 }).join("")}</section>`;
}
function moveControls(){
 const {t,i,r,side}=getPlayer();
 const [h,ab,hr]=stories.get(focus);
 const next=book.teams[1-side];
 const other=next.rows.find(x=>stories.has(x.playerId)&&x.label===(side?"Cedar":"Beacon"))||next.rows.find(x=>stories.has(x.playerId));
 const bench=book.reserves[teamId(t)];
 const picks=(list,index,action,caption)=>`<label>${caption}<select data-action="${action}">${list.map((s,n)=>`<option value="${n}" ${n===index?"selected":""}>${s}</option>`).join("")}</select></label>`;
 return `<div class="editor">
 <div class="bio" style="${colors(t)}"><div class="eyebrow">${t.league.displayName} · DK</div><h2>${name(r)} <span>#${r.number}</span></h2>
 <div class="line">${[["Hits",h],["At bats",ab],["HR",hr],["AVG",(h/ab).toFixed(3).slice(1)]].map(([a,b])=>`<div><strong>${b}</strong><small>${a}</small></div>`).join("")}</div>
 <div class="identity">Player ID &nbsp; ${focus.slice(0,8).toUpperCase()} &nbsp; · &nbsp; Sample stats</div></div>
 <div class="moves"><div class="movehead"><h3>${i===9?"On the bench":"Edit the lineup"}</h3>${history.length?'<button class="textbtn" data-do="undo">↶ Undo last move</button>':""}</div>
 ${i===9?`<p>${name(r)} keeps the same season line on the bench. Pick a starter to replace.</p><div class="controls"><label>Replace<select id="sub">${t.rows.map((x,n)=>`<option value="${n}">#${x.number} ${name(x)} · ${abbr[x.pos]}</option>`).join("")}</select></label><button class="solid" data-do="return">Bring in ${name(r)}</button></div>`:
 `<div class="controls">${picks(bats.slice(0,9),i,"order","Batting slot")}${picks(positions,r.pos,"position","Field position")}</div>
 <div class="actions"><button class="solid" data-do="trade" data-id="${other.playerId}">Trade for ${name(other)} ⇄</button><button class="neutral" data-do="bench">Swap with #${bench.number} ${name(bench)}</button></div>`}
 </div></div>
 <div class="message" role="status"><b>Office note</b><span>${notice}</span></div>`;
}
function breakdown(){
 return `<details><summary>View both batting orders &nbsp;·&nbsp; 9 active + 1 reserve each</summary><div class="orders">${book.teams.map(t=>`<table><caption>${t.league.displayName}</caption><thead><tr><th>Slot</th><th>Player</th><th>Field</th></tr></thead><tbody>${roster(book,t).map((r,i)=>`<tr class="${r.playerId===focus?"chosen":""}"><td>${i===9?"Bench":i+1}</td><td>#${r.number} ${name(r)} ${r.captain?" · Cpt":""}</td><td>${i===9?"—":abbr[r.pos]}</td></tr>`).join("")}</tbody></table>`).join("")}</div></details>`;
}
function forward(n,title){return `<div class="forward"><button data-do="step" data-id="${n}" class="solid">${title} &nbsp; →</button></div>`;}
function lineupPage(){
 return title("Commissioner demo   /   Week 01","One character, five players.","All five play as DK. Pick a shirt, change the lineup or make a trade. Follow the number and batting line.")+
 shelf()+`<p class="fine">Illustrative shirts and fictional stats. The numbers identify league players here. In-game jersey numbers are unverified.</p>`+
 moveControls()+breakdown()+forward(1,"Check both streams");
}
function lock(){
 const game=book.games[0], settings={version:"2.3.0",stadium:stadiumFor(book,game.venueTeam),rehearsal:true,tagSetId:-1,starSkills:true,mercy:false,
  away:{logo:32,port:1,player:club(book,game.away).player},home:{logo:0,port:0,player:club(book,game.home).player}};
 const {lineup}=makeLineup(book,game,settings);
 ensureBootSupported(lineup);
 book=saveSnapshot(book,game,lineup);
}
function checkSide(i){
 const lineup=JSON.parse(JSON.stringify(currentLineup(book,book.games[0])));
 if(i===1 && stale){
  const p=lineup.home.players;
  [p[0].fieldingPosition,p[1].fieldingPosition]=[p[1].fieldingPosition,p[0].fieldingPosition];
 }
 const hud=startingHud(lineup);
 validateStartingHud(lineup,hud);
 checks[i]=JSON.stringify(hud);
}
function streamPage(){
 const game=book.games[0], l=currentLineup(book,game);
 const ok=checks.every(Boolean)&&checks[0]===checks[1];
 const count=checks.filter(Boolean).length;
 const result=checkSeriesGame(book,game.id,l);
 const match=`<div class="fixture"><div><span>Game 1</span><b>${l.away.abbreviation} at ${l.home.abbreviation}</b></div><div><span>Venue</span><b>${l.stadium}</b></div><div><span>Players</span><b>${l.away.players.length+l.home.players.length} active</b></div><div><span>Host</span><b>${club(book,game.host).player} · Home</b></div></div>`;
 const active=[...l.away.players,...l.home.players].filter(p=>p.sourceCharId===2);
 const selected=active.find(p=>p.playerId===(preview||focus))||active[0];
 const scene=ok?previewAtBat(l,selected.playerId):null;
 const choose=scene?`<div class="atbat"><b>Preview a DK at bat</b><div>${active.map(p=>
  `<button data-do="preview" data-id="${p.playerId}" aria-pressed="${p.playerId===selected.playerId}">${p.displayName} #${p.number}</button>`).join("")}</div></div>`:"";
 const label=(title,p)=>`<div><small>${title} · ${p.teamId===l.away.teamId?"PIN":"HBR"}</small><strong>#${p.number} ${p.displayName}</strong><span>${p.character} · Batting ${p.slot+1}</span></div>`;
 const card=scene?`<div class="duo">${label("At bat",scene.batter)}${label("Pitching",scene.pitcher)}</div>`:
  `<div class="locked">${!ok&&count===2?"Lineups differ. Stop before play.":ok?"Check the live game.":"Check both files to preview the names."}</div>`;
 const panel=(t,i)=>`<article class="monitor" style="${colors(t)}">
 <div class="screen"><div class="station">${clubLogo(i)}<strong>${t.league.displayName}</strong><small>Mock feed</small></div>
 <div class="score"><div><span>PIN</span><b>3</b></div><div><span>HBR</span><b>2</b></div><small>${scene?.top===false?"▼":"▲"} 6th<br>1 out</small></div>${card}</div>
 <div class="check"><div class="eyebrow">Computer 0${i+1}</div>
 <h3>${t.player} · ${i?"Home":"Away"}</h3><p>${i?"Harbor builds from its own copy of the matchup.":"Summit builds from the confirmed batting order."}</p>
 <button class="${checks[i]?"neutral":"solid"}" data-do="check" data-id="${i}">${checks[i]?"✓ Recheck":"Check"} ${t.player}’s file</button></div></article>`;
 return title("Match day   /   Rehearsal","Two streams, one lineup.","Run the lineup check for each club. This demo builds and compares two starting HUD files in memory. No game or stream is connected.")+
 match+choose+`<div class="pair" aria-live="polite">${book.teams.map(panel).join("")}</div>
 <div class="verdict ${ok?"ok":count===2?"warn":""}"><div role="status"><h3>${ok?"Starting files match":count===2?"Stop · Lineups differ":count+" of 2 files checked"}</h3>
 <p>${ok?"Pick another DK to update both mock feeds. In a real game, compare both the starting file and the artwork pack before play.":count===2?"Harbor’s sample has two fielders switched. Restore the confirmed copy and recheck Harbor.":"Both feeds use your demo lineup. The scores and at-bats are examples."}</p></div>
 <button data-do="stale" class="neutral">${stale?"Restore Harbor’s copy":"Try a stale Harbor file"}</button></div>
 <div class="explainer"><h3>What each streamer does</h3>
 <ol><li><b>Build locally.</b> Use the confirmed matchup, a clean disc and matching private artwork. Check both full hashes before starting.</li>
 <li><b>Open Project Rio Stream Helper (PRSH).</b> On each computer select Connections → Project Rio, choose the local <code>decoded.hud.json</code> and enable Follow on Scoreboard 1.</li>
 <li><b>Compare the first pitch.</b> Start watching in Front Office before play. Check both scores and sides. Each streamer can add a private Front Office URL to OBS for individual names and numbers. Each streamer saves a private result for the organizer.</li></ol>
 <p>${result.errors.length?"Check your lineup.":"Game 1 passes the sample lineup rules."} The commissioner still checks pitcher use and fatigue. In Game 3, Player 1 hosts as the away club.</p></div>`+forward(2,"Review the pilot");
}
const examples=[
 ["Wishlist Bobo’s Big Tower","WBT",381,53,164,265,2,34],
 ["Wishlist Bobo’s Big Tower","WBT",382,53,133,257,2,32],
 ["Swingers","SWG",361,49,90,224,12,49],
 ["Swingers","SWG",363,49,73,218,23,55]
];
const practice=new Map([
 [381,["pitcher",3,5,1,4,87]],[382,["catcher and captain",3,5,1,2,0]],
 [361,["pitcher",2,5,0,4,42]],[363,["first baseman and captain",3,5,1,3,0]]
]);
function seasonExample(index=0) {
 const [club,abbr,leagueId,games,hits,ab,hr,rbi]=examples[index];
 const [role,localHits,localAb,localHr,localRbi,throws]=practice.get(leagueId);
 return `<div class="eyebrow">Season 2 &nbsp; / &nbsp; Published league records</div>
 <h2>The league already tracks each DK.</h2>
 <p>Choose a number to see the batting line for that league ID. Each club lists two DKs. All four play as the same native character.</p>
 <div class="s2choices">${examples.map(([club,abbr,id],i)=>`<button type="button" aria-label="${club} DK ${id}" data-s2="${i}" aria-pressed="${index===i}" class="${abbr}"><span>${abbr}</span><strong>${id%100}</strong><small>DK ${id}</small></button>`).join("")}</div>
 <div class="s2record" aria-live="polite"><div><b>${club}</b><small>League ID ${leagueId} &nbsp; · &nbsp; ${games} games</small></div>
 <div class="s2numbers">${[["Hits",hits],["At bats",ab],["HR",hr],["RBI",rbi]].map(([title,n])=>`<div><b>${n}</b><small>${title}</small></div>`).join("")}</div></div>
 <div class="practiceLine"><b>Separate CPU practice &nbsp; · &nbsp; WBT 13–10 SWG</b>
 <span>DK ${leagueId} started as ${role}. In this one game, he went ${localHits}-for-${localAb} with ${localHr} HR, ${localRbi} RBI and ${throws} pitches.</span>
 <small>This test used the published roster. It added no league stats.</small></div>
 <p class="s2note">The colors and shirt numbers are examples. The practice season links all 140 published IDs to individual players across 14 clubs. We still need to confirm how the league assigns each stat line.</p>
 <small>Source &nbsp;·&nbsp; <a href="https://mariobaseball.tv/api/data/teams-stats" target="_blank" rel="noopener noreferrer">League team data</a> &nbsp;·&nbsp; Dec 22, 2026</small>`;
}

function tradeTable(after=false){
 const lines=after?[
   ["Harbor",4,"63","Jetty",2,5,1,3,0],["Harbor",7,"24","Cedar",3,4,1,2,34],
   ["Summit",1,"7","Aspen",1,6,0,1,0],["Summit",4,"19","Beacon",5,5,0,2,0],["Summit",5,"51","Juniper",2,4,0,3,0]
 ]:[
   ["Summit",1,"24","Cedar",4,7,2,4,0],["Summit",2,"7","Aspen",7,7,2,7,83],
   ["Summit",5,"51","Juniper",6,7,2,5,0],["Harbor",2,"19","Beacon",2,4,0,0,23],["Harbor",5,"63","Jetty",0,4,0,0,0]
 ];
 return `<div class="atbat"><div>${["Before the trade","After the trade"].map((text,i)=>
  `<button type="button" data-game="${i}" aria-pressed="${Number(after)===i}">${text}</button>`).join("")}</div>
 <strong>${after?"Harbor 8–13 Summit":"Summit 29–1 Harbor"}</strong></div>
 <p>${after?"Cedar batted seventh for Harbor and threw 34 pitches in relief. Beacon went 5-for-5 for Summit. Both kept their numbers and personal artwork.":"Cedar led off for Summit. Beacon batted second for Harbor. Their clubs exchanged the two players before the rematch."}</p>
 <table><caption>Actual practice stats · Sample clubs and player names</caption>
 <thead><tr><th>Player</th><th>Batting slot</th><th>H / AB</th><th>HR</th><th>RBI</th><th>Pitches</th></tr></thead>
 <tbody>${lines.map(([club,slot,n,name,h,ab,hr,rbi,pitches])=>`<tr><th><b class="chip ${club==="Harbor"?"home":"away"}">#${n}</b> ${name}</th><td>${club} · ${slot}</td><td>${h} / ${ab}</td><td>${hr}</td><td>${rbi}</td><td>${pitches}</td></tr>`).join("")}</tbody></table>`;
}

function rehearsal(){
 return `<section class="trial">
 <div class="eyebrow">Two nine-inning practices &nbsp; / &nbsp; Linux</div>
 <h2>Five DKs, five stat lines.</h2>
 <p>These two CPU games used a fixed trade. Try both tabs to follow the players. Front Office kept all 18 identities across the games and left official standings untouched.</p>
 <div class="rematch" aria-live="polite">${tradeTable()}</div>
 <div class="trialnotes"><p><b>Broadcast check</b> Two local test clients read the official Stream Helper feed. Both identified all five players across 38 sampled events. A stale game ID showed no labels.</p>
 <p><b>All 54 characters</b> Seven more games covered all six parks. Every character played next to a copy on the same club. Front Office matched all 126 stat lines to the original players.</p>
 <p><b>When to stop</b> The live board can call a game over early when mercy is off. Check the final report before posting a score.</p>
 <p><b>Club badges</b> Two independent Stream Helper profiles imported the same league book. Both showed the right club badges when the players changed sides.</p>
 <p><b>Still to prove</b> The test used color patterns and experimental texture code. We need a visual check during swaps, finished uniforms, Windows play and two real streams in sync.</p>
 <details class="walkoff"><summary>What if the last run wins it?</summary><p>A separate test ended on a walk-off. The live board still read 14–14. The completed Rio report credited the winning run. Front Office checked the last play and recorded the home win.</p>
 <div class="finish" aria-label="Away 14, home 15, final"><b>Away &nbsp; 14</b><span>Final</span><b>15 &nbsp; Home</b></div>
 <p>Each streamer can save a final graphic from the report and switch scenes. The organizer checks both reports before scoring the game.</p></details></div></section>`;
}

function pilotPage(){
 const lineup=JSON.parse(JSON.stringify(currentLineup(book,book.games[0])));
 if(star) lineup.away.players.find(p=>p.fieldingPosition!==0).superstar=true;
 let supported=true;
 try {ensureBootSupported(lineup);} catch {supported=false;}
 return title("Decision   /   Before the January draft","Can we run one private pilot?","Ask the mode owner for the exact mode ID, the active code list and an approved way to test without posting game data. Confirm this before the first pitch.")+
 `<section class="decision"><div><div class="eyebrow">Proposed trial</div><h2>Two players. Nine innings.</h2><p>Use the approved All-Star Superstar Baseball League And Streamer Tournament settings. Test five distinct looks, two local broadcasts and one result after a sample trade.</p></div>
 <div class="stamp">PRIVATE<br><strong>PILOT</strong><br>APPROVAL NEEDED</div></section>
 <div class="guard"><div><div class="eyebrow">Try the export rule</div><h3 role="status">${supported?"No Superstars requested":"Export blocked · Superstar required"}</h3>
 <p>${supported?"This lineup passes the Superstar check only. Try a later game where a club must use one.":"This sample uses Rio 2.3.0, where Fast Reset skips the bonus. The normal menu applied one Star in an offline test. Keep the required Star and verify duplicate selection in the approved mode."}</p></div>
 <button class="neutral" data-do="star">${star?"Return to Game 1":"Test a required Superstar"}</button></div>
 <section class="examples">${seasonExample()}</section>
 ${rehearsal()}
 <div class="explainer"><h3>What needs a yes</h3><ol>
 <li><b>Mode and privacy.</b> Will the owner approve shared code that lets the game load a different outfit for each batting slot? A tagged human game may post to Rio. Stop without a confirmed nonposting route.</li>
 <li><b>Artwork and equipment.</b> Both players need matching locally built packs. Verify the Windows setup and a real NetPlay match. Neither is proven here.</li>
 <li><b>Result checks.</b> Save both final HUDs and reports. Confirm every player and count the game once. Stop if duplicate players cannot be distinguished.</li></ol></div>
 <div class="forward"><button class="solid" data-do="reset">↺ &nbsp;Restart walkthrough</button></div>`;
}
function edit(fn,text){
 const previous=book;
 let next=fn();
 for(const team of next.teams){
  if(!team.rows.some(r=>r.captain))next=changePlayer(next,teamId(team),team.rows.findIndex(r=>r.source===2),{captain:true});
 }
 history.push(previous);
 book=next; notice=text; checks=[null,null]; stale=false; star=false;
}
function draw(keep){
 const opened=desk.querySelector("details")?.open;
 desk.innerHTML=banner()+`<main class="wrap">${[lineupPage,streamPage,pilotPage][step]()}</main><footer class="wrap"><b>Front Office</b> Offline walkthrough · Changes stay on this page</footer>`;
 if(opened&&desk.querySelector("details")) desk.querySelector("details").open=true;
 if(keep)desk.querySelector(keep)?.focus({preventScroll:true});
}
function handle(button){
 const {do:action,id}=button.dataset;
 const {t,i,r}=getPlayer();
 if(action==="step"||action==="reset"){
  if(action==="reset")reset();
  else{
   if(step===0)preview=null;
   if(+id>0&&!checks.some(Boolean)&&step===0)lock();
   step=+id;
  }
  draw("h1");window.scrollTo(0,0);return;
 }
 if(action==="select"){
  focus=id;
  const chosen=getPlayer();
  notice=`${name(chosen.r)} wears #${chosen.r.number} for ${chosen.t.league.displayName}. Try a different role or club.`;
 }
 if(action==="undo"){
  book=history.pop();checks=[null,null];stale=false;star=false;notice="Last move undone. The player records are unchanged.";
 }
 if(action==="bench"||action==="return"){
  const idx=action==="bench"?i:Number(document.querySelector("#sub").value);
  const incoming=book.reserves[teamId(t)];
  edit(()=>rotateReserve(book,teamId(t),idx),`${name(incoming)} takes batting slot ${idx+1}. ${name(t.rows[idx])} moves to the bench with the same player ID.`);
 }
 if(action==="trade"){
  const target=getPlayer(id);
  const a=teamId(t), b=teamId(target.t);
  edit(()=>{
   const draft=proposeTrade(book,[{from:a,to:b,playerId:focus},{from:b,to:a,playerId:id}]);
   return executeTrade(draft,draft.proposals.at(-1).id);
  },`${name(r)} joins ${target.t.league.displayName}. ${name(target.r)} goes to ${t.league.displayName}. The shirt changes color. #${r.number} keeps the same ID and stats.`);
 }
 if(action==="preview")preview=id;
 if(action==="check")checkSide(+id);
 if(action==="stale"){stale=!stale;checks[1]=null;if(stale)checkSide(1);}
 if(action==="star")star=!star;
 draw(action==="select"?`[data-id="${id}"]`:`[data-do="${action}"]${id!==undefined?'[data-id="'+id+'"]':''}`);
}
desk.addEventListener("click",e=>{
 const game=e.target.closest("button[data-game]");
 if(game){
  const table=game.closest(".rematch");
  table.innerHTML=tradeTable(game.dataset.game==="1");
  table.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  return;
 }
 const choice=e.target.closest("button[data-s2]");
 if(choice){
  const i=Number(choice.dataset.s2);
  const box=choice.closest(".examples");
  box.innerHTML=seasonExample(i);
  box.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  return;
 }
 const b=e.target.closest("button[data-do]");if(b)handle(b);});
desk.addEventListener("change",e=>{
 const k=e.target.dataset.action;
 if(!k)return;
 const {t,i,r}=getPlayer(), n=+e.target.value;
 edit(()=>changePlayer(book,teamId(t),i,{[k]:n}),k==="order"?`${name(r)} now bats ${bats[n]}. Field position stays at ${positions[r.pos].toLowerCase()}.`:`${name(r)} moves to ${positions[n].toLowerCase()} and still bats ${bats[i]}.`);
 draw(`[data-action="${k}"]`);
});
reset();draw();
