// "My next game" for a player who joined a league: who is next, both lineups, the rosters in Rio, and the steps.
// The league comes from a website that anybody can run. Everything is checked here before it is used.
// The website has each club's current lineup. Only the organizer's matchup file has the lineup of one game.
import {uuid} from "./league.mjs";
import {captainSlots,positions} from "./rio-roster.mjs";
import {rioVersions} from "./rio-versions.mjs";
import {stadiums} from "./league-transactions.mjs";
import {stockCharacters,stockHands,stockLogos} from "./stock-results.mjs";
import {checkMatchup} from "./season-match.mjs";
import {readDesigns} from "./season-share.mjs";
import {copyNotice,gameRoster,parkName,quickGuide} from "./season-quick.mjs";
import {lineupTables,obsSource,watchStart} from "./season-schedule.mjs";
import {receiver} from "./season-receiver.mjs";

const sides=["away","home"];
const record=x=>x && typeof x==="object" && !Array.isArray(x);
const list=(x,max)=>Array.isArray(x) ? x.slice(0,max) : [];
const isId=x=>typeof x==="string" && uuid.test(x);
const count=x=>Number.isInteger(x) && x>=0 && x<=65535;
const whole=(x,max)=>Number.isInteger(x) && x>=0 && x<=max;
const games=n=>n+(n===1 ? " game" : " games");

/** One line of visible text. Leaves out what could break the line or turn the text around. */
export function clean(value,fallback="") {
  if (typeof value!=="string") return fallback;
  const text=value.slice(0,1000).replace(/[\p{Cf}\p{Cs}\p{Co}]/gu,"").replace(/[\p{Cc}\s]+/gu," ").trim();
  let short="";
  for (const c of text) {
    if (short.length+c.length>64) break;
    short+=c;
  }
  return short.trim() || fallback;
}

/** The league in the shape that the rest of this file uses. A game with a wrong value is left out. */
export function readLeague(league) {
  const s=league?.season;
  const id=league?.manifest?.season?.id ?? s?.season?.id;
  if (!record(s) || !isId(id) || !isId(league.clubId) || !Array.isArray(s.clubs) || !Array.isArray(s.games))
    throw Error("Front Office cannot read what the league website sent. Select Refresh. If that does not help, tell the organizer.");
  const clubs=new Map();
  for (const c of list(s.clubs,64)) {
    if (!record(c) || !isId(c.id)) continue;
    const code=/^[A-Z0-9]{2,5}$/.test(c.code) ? c.code : "CLUB";
    const color=(value,other)=>typeof value==="string" && /^#[0-9a-f]{6}$/i.test(value) ? value : other;
    const {kind,name}=record(c.stadium) ? c.stadium : {};
    clubs.set(c.id,{id:c.id,name:clean(c.name,code),code,primaryColor:color(c.primary,"#244691"),secondaryColor:color(c.secondary,"#ffd465"),
      stadium:kind==="flex" ? {kind} : ["fixed","wild"].includes(kind) && stadiums.includes(name) ? {kind,name} : null});
  }
  const me=clubs.get(league.clubId);
  if (!me) throw Error("Your club is not in this league any more. Ask the organizer, or join the league again with another club.");
  const known=x=>clubs.has(x) ? x : null;
  const schedule=[],used=new Set();
  for (const g of list(s.games,2000)) {
    if (!record(g) || !isId(g.id) || used.has(g.id) || g.away===g.home && known(g.away)) continue;
    used.add(g.id);
    const series=isId(g.seriesId) && count(g.game) && g.game>0 && count(g.of) && g.of>=g.game &&
      (g.week==="Floating" || count(g.week)) ? {id:g.seriesId,week:g.week,game:g.game,of:g.of,playoff:g.playoff===true,
        host:known(g.host),stadiumOwner:known(g.stadiumOwner)} : null;
    const result=record(g.result) && count(g.result.away) && count(g.result.home) ? {away:g.result.away,home:g.result.home} : null;
    schedule.push({id:g.id,round:clean(g.round,"Game"),away:known(g.away),home:known(g.home),series,result,order:schedule.length});
  }
  const records=new Map();
  for (const r of list(s.standings?.rows,64))
    if (record(r) && clubs.has(r.club) && [r.wins,r.losses,r.ties].every(count)) records.set(r.club,
      {wins:r.wins,losses:r.losses,ties:r.ties,rank:count(r.rank) && r.rank>0 ? r.rank : null,tied:r.tied===true});
  const mode=s.rio?.tag_set_id,version=s.rio?.version;
  return {id,name:clean(s.season?.name,"Your league"),clubs,me,games:schedule,records,
    seriesRules:s.standings?.rule==="series",
    tagSetId:Number.isSafeInteger(mode) && mode>0 ? mode : undefined,
    version:typeof version==="string" && Object.hasOwn(rioVersions,version) ? version : null};
}

const opponentOf=(view,g)=>view.clubs.get(g.away===view.me.id ? g.home : g.away) ?? null;
const winner=g=>g.result.away===g.result.home ? null : g.result.away>g.result.home ? g.away : g.home;

/** The games of this series so far, counted for both clubs. */
export function seriesScore(view,game) {
  if (!game.series) return null;
  const all=view.games.filter(g=>g.series?.id===game.series.id).sort((a,b)=>a.series.game-b.series.game);
  const played=all.filter(g=>g.result);
  const wins=id=>played.filter(g=>id && winner(g)===id).length;
  const opponent=opponentOf(view,game);
  return {played,mine:wins(view.me.id),theirs:wins(opponent?.id),ties:played.filter(g=>!winner(g)).length,
    earlier:all.filter(g=>!g.result && g.series.game<game.series.game)};
}

/**
 * The open games of the player's club, the next one first: a series that has begun, then the weeks in order, then
 * floating series, then playoffs. A game without an opponent comes last, because nobody can play it yet.
 */
export function openGames(view) {
  const own=view.games.filter(g=>[g.away,g.home].includes(view.me.id));
  const begun=new Set(own.filter(g=>g.result && g.series).map(g=>g.series.id));
  const first=new Map();
  for (const g of own) if (g.series && !first.has(g.series.id)) first.set(g.series.id,g.order);
  const key=g=>{
    const s=g.series;
    return [opponentOf(view,g) ? 0 : 1,s && begun.has(s.id) ? 0 : 1,s?.playoff ? 2 : s?.week==="Floating" ? 1 : 0,
      s && !s.playoff && s.week!=="Floating" ? s.week : 0,s ? first.get(s.id) : g.order,s?.game ?? 0];
  };
  // A playoff series ends when one club cannot be caught.
  const decided=g=>{
    if (!g.series?.playoff) return false;
    const {mine,theirs}=seriesScore(view,g);
    return Math.max(mine,theirs)>g.series.of/2;
  };
  const open=own.filter(g=>!g.result && !decided(g)).map(g=>[key(g),g])
    .sort(([a],[b])=>{
      const i=a.findIndex((n,i)=>n!==b[i]);
      return i<0 ? 0 : a[i]-b[i];
    }).map(([,g])=>g);
  return {open,status:open.length ? "open" : own.length ? "finished" : view.games.length ? "none-for-club" : "no-schedule"};
}

export function gameLabel(g) {
  if (!g.series) return g.round;
  const {week,game,of,playoff}=g.series;
  return (playoff ? "Playoffs" : week==="Floating" ? "Any week" : "Week "+week)+" · Game "+game+" of "+of;
}

/** Returns the park if the website settles it, and a sentence for the player. */
export function stadiumOf(view,g) {
  const ask="Nobody has chosen it on the website. Ask the organizer.";
  if (!g.series) return {text:"Agree on one with your opponent, or ask the organizer."};
  const {playoff,game,stadiumOwner}=g.series;
  const owner=view.clubs.get(stadiumOwner);
  const [a,h]=[g.away,g.home].map(id=>view.clubs.get(id)?.stadium);
  // The rule of the schedule: with the same park, both clubs agree on the one for game three.
  if (!playoff && game===3 && a?.name && a.name===h?.name)
    return {text:"Both clubs have "+parkName(a.name)+". Agree on a stadium for this game, or let Rio draw one. Tell the organizer."};
  if (!owner?.stadium) return {text:ask};
  const mine=owner===view.me;
  if (owner.stadium.kind==="flex") return {text:mine ? "You pick it. Tell your opponent and the organizer before the game." :
    owner.name+" pick it. Ask them before the game."};
  return {name:owner.stadium.name,text:parkName(owner.stadium.name)+", "+(mine ? "your park" : "the park of "+owner.name)};
}

function recordText(view,id) {
  const r=view.records.get(id);
  if (!r) return "no games yet";
  return r.wins+"–"+r.losses+(r.ties ? "–"+r.ties : "")+(r.rank && r.wins+r.losses+r.ties ? ", "+(r.tied ? "tied for " : "")+"place "+r.rank : "");
}

function seriesText(view,g) {
  const s=seriesScore(view,g);
  if (!s) return "";
  if (!s.played.length) return "Not started";
  const scores=s.played.map(p=>"Game "+p.series.game+": "+view.clubs.get(p.away).code+" "+p.result.away+", "+view.clubs.get(p.home).code+" "+p.result.home);
  const lead=s.mine===s.theirs ? "Tied "+s.mine+"–"+s.theirs : s.mine>s.theirs ? "You lead "+s.mine+"–"+s.theirs :
    opponentOf(view,g).name+" lead "+s.theirs+"–"+s.mine;
  return lead+" ("+scores.join("; ")+")";
}

/** The answers about one game, as pairs of a heading and a text. */
export function gameFacts(view,g) {
  const other=opponentOf(view,g),host=view.clubs.get(g.series?.host);
  return [
    ["Home and away",g.home===view.me.id ? "You are the home club. You bat second." : "You are the away club. You bat first."],
    ["Who opens the lobby",!host ? "Agree with your opponent" : host===view.me ? "You host" : other ? other.name+" host" : "Not decided yet"],
    ["Stadium",stadiumOf(view,g).text],
    ["Season so far","You: "+recordText(view,view.me.id)+(other ? " · "+other.name+": "+recordText(view,other.id) : "")],
    ...(g.series ? [["This series",seriesText(view,g)]] : [])
  ];
}

/** A club from its roster file on the website. Returns the nine players, or what is missing. */
export function readClubRoster(doc,clubId) {
  const no=problem=>({problem});
  if (doc===undefined || doc===null) return no("missing");
  if (!record(doc) || doc["Roster Format"]!==1 || doc.ID!==clubId.replaceAll("-","") || !Array.isArray(doc.Players) || doc.Players.length!==9)
    return no("unreadable");
  const ids=new Set(),players=[];
  for (const p of doc.Players) {
    if (!record(p)) return no("unreadable");
    if (p.CharID===undefined) return no("incomplete");
    const number=p["Jersey Number"] ?? "";
    if (!whole(p.CharID,53) || !whole(p["Fielding Position"],8) || !["Batting Hand","Fielding Hand"].every(k=>whole(p[k],1)) ||
        !["Superstar","Captain"].every(k=>p[k]===undefined || whole(p[k],1)) || !isId(p["Player ID"]) || ids.has(p["Player ID"]) ||
        !/^[0-9]{0,3}$/.test(String(number))) return no("unreadable");
    ids.add(p["Player ID"]);
    const character=stockCharacters[p.CharID];
    players.push({playerId:p["Player ID"],displayName:clean(p["Player Name"],character),number:String(number),sourceCharId:p.CharID,character,
      battingHand:stockHands[p["Batting Hand"]],fieldingHand:stockHands[p["Fielding Hand"]],fieldingPosition:p["Fielding Position"],
      captain:p.Captain===1,superstar:p.Superstar===1});
  }
  const captains=players.filter(p=>p.captain);
  if (new Set(players.map(p=>p.fieldingPosition)).size!==9 || captains.length!==1 || !captainSlots.has(captains[0].sourceCharId))
    return no("incomplete");
  return {players};
}

/** Both current lineups from the website, in the shape of a confirmed one but without what only the organizer knows. */
export function websiteLineup(view,rosters,g) {
  const lineup={confirmed:false,tagSetId:view.tagSetId,stadium:stadiumOf(view,g).name},problems=[];
  for (const side of sides) {
    const club=view.clubs.get(g[side]);
    if (!club) return {problems:[]};
    const {players,problem}=readClubRoster(rosters?.[club.id],club.id);
    if (problem) problems.push({club,problem});
    lineup[side]={teamId:club.id,abbreviation:club.code,displayName:club.name,players};
  }
  return problems.length ? {problems} : {lineup:separateNames(lineup),problems};
}

/** Rio shows only the name in its list, so two clubs with the same one get their code. */
function separateNames(lineup) {
  if (lineup.away.displayName.toLowerCase()!==lineup.home.displayName.toLowerCase()) return lineup;
  const named=side=>({...lineup[side],displayName:clean(lineup[side].displayName.slice(0,50))+" ("+lineup[side].abbreviation+")"});
  return {...lineup,away:named("away"),home:named("home")};
}

/** In series leagues a club gets one Superstar for each lost game, in playoffs for each game it is behind. */
export function starNotes(view,g,lineup) {
  if (!view.seriesRules || !g.series) return [];
  const s=seriesScore(view,g);
  if (s.earlier.length) return [];
  return sides.flatMap(side=>{
    const mine=g[side]===view.me.id,won=mine ? s.mine : s.theirs,lost=mine ? s.theirs : s.mine;
    const due=g.series.playoff ? Math.max(0,lost-won) : lost;
    const has=lineup[side].players.filter(p=>p.superstar).length;
    return due===has ? [] : [lineup[side].displayName+": "+due+" in this game, "+has+" on the website."];
  });
}

const tell=p=>!p ? "—" : (p.number ? "#"+p.number+" " : "")+clean(p.displayName,"No name")+" · "+(p.character ?? "no character")+" · "+
  (positions[p.fieldingPosition] ?? "no position")+" · "+(p.battingHand?.[0] ?? "?")+"/"+(p.fieldingHand?.[0] ?? "?")+
  (p.captain ? " · captain" : "")+(p.superstar ? " · Superstar" : "");

/** Each batting spot that is not the same: where, before, after. */
export function spotDifferences(before,after,label="Batter") {
  return Array.from({length:9},(_,i)=>[label+" "+(i+1),tell(before[i]),tell(after[i])]).filter(([,a,b])=>a!==b);
}

/** What the organizer's file says differently from the website. */
export function matchupDifferences(view,g,website,confirmed) {
  const rows=[];
  if (g.away!==confirmed.away.teamId) rows.push(["Home club",view.clubs.get(g.home).name,clean(confirmed.home.displayName)]);
  const park=stadiumOf(view,g).name;
  if (park && park!==confirmed.stadium) rows.push(["Stadium",parkName(park),parkName(confirmed.stadium)]);
  if (website) for (const side of sides) {
    const club=confirmed[side];
    const other=sides.map(s=>website[s]).find(t=>t.teamId===club.teamId);
    if (other) rows.push(...spotDifferences(other.players,club.players,club.abbreviation+" batter"));
  }
  return rows;
}

/** Finds the game of a matchup file, or says why this player cannot use it. */
export function matchupGame(view,lineup) {
  const refuse=why=>{ throw Error(why); };
  if (lineup.bookId!==view.id) refuse("This matchup file is from another league or season. Choose the file for "+view.name+".");
  const g=view.games.find(g=>g.id===lineup.gameId);
  if (!g) refuse("This game is not on the league website yet. Select Refresh and open the file again.");
  const clubs=sides.map(side=>lineup[side].teamId);
  if (!clubs.includes(view.me.id)) refuse("This matchup file is for a game of two other clubs. Ask the organizer for yours.");
  if (g.result) refuse("This game is already on the website with a result. Choose the matchup file of your next game.");
  if (!clubs.includes(g.away) || !clubs.includes(g.home)) refuse("The website has other clubs for this game. Ask the organizer which one is right.");
  return g;
}

// The opened matchup files stay on this computer until their game is played.
const storeKey="front-office.my-matchups.v1";
function readStore() {
  try {
    const all=JSON.parse(localStorage.getItem(storeKey));
    return record(all) ? all : {};
  } catch {return {};}
}
function savedMatchups(view) {
  const saved=readStore()[view.id],result=new Map();
  for (const doc of record(saved) ? Object.values(saved) : []) try {
    result.set(matchupGame(view,checkMatchup(doc).lineup).id,doc);
  } catch {/* played, or from another version */}
  return result;
}
function storeMatchups(leagueId,docs) {
  const all=readStore();
  delete all[leagueId];
  if (docs?.size) all[leagueId]=Object.fromEntries(docs);
  localStorage.setItem(storeKey,JSON.stringify(all));
}
/** For a player who leaves a league. */
export const forgetMatchups=leagueId=>storeMatchups(leagueId);

/** The lineup in a roster file that is already in Rio. Anybody can have changed it, so every value may be missing. */
function rosterInRio(doc) {
  return list(doc?.Players,9).map(p=>record(p) && p.CharID!==undefined ? {displayName:clean(p["Player Name"]),number:clean(p["Jersey Number"]),
    character:stockCharacters[p.CharID],fieldingPosition:p["Fielding Position"],battingHand:stockHands[p["Batting Hand"]],
    fieldingHand:stockHands[p["Fielding Hand"]],captain:p.Captain===1,superstar:p.Superstar===1} : null);
}
export function rioDifferences(inRio,side) {
  const logo=n=>stockLogos[n] ?? "The game chooses";
  const name=clean(inRio?.Name,"No name");
  return [...(name===clean(side.displayName) ? [] : [["Name",name,side.displayName]]),
    ...(logo(inRio?.Logo)===logo(side.logo) ? [] : [["Logo",logo(inRio?.Logo),logo(side.logo)]]),
    ...spotDifferences(rosterInRio(inRio),side.players)];
}

// What the player chose and wrote, while the app is open. The screen around this may be drawn again at any time.
const memory=new Map();

function shownGame(view) {
  const {open}=openGames(view);
  return open.find(g=>g.id===memory.get(view.id)?.gameId) ?? open[0];
}
/** The two roster files for Rio, away first. */
function rosterFiles(lineup) {
  const clubs=separateNames(lineup);
  return sides.map(side=>gameRoster(clubs,side));
}

/**
 * What “Put rosters in Rio” writes for the game on the screen: {opponent, files: [own club, opponent]}.
 * From the matchup file if the player opened one, else from the website. Without both lineups there is only the own club,
 * as the website has it.
 */
export function gameRosters(league) {
  const alone={opponent:null,files:[record(league?.rosters) ? league.rosters[league.clubId] ?? null : null]};
  let view;
  try {view=readLeague(league);}
  catch {return alone;}
  const g=shownGame(view);
  if (!g || !opponentOf(view,g)) return alone;
  const confirmed=savedMatchups(view).get(g.id)?.lineup;
  const lineup=confirmed ?? websiteLineup(view,league.rosters,g).lineup;
  if (!lineup || confirmed && confirmed.startMethod!=="rosters") return alone;
  const files=rosterFiles(lineup);
  return {opponent:opponentOf(view,g).id,files:lineup.home.teamId===view.me.id ? files.reverse() : files};
}

// The setup check compares Rio's folder with gameRosters() and looks again after this.
const tellCheck=()=>window.dispatchEvent(new Event("rio-rosters-changed"));

// The window of an organizer also has controls for the OBS labels. The screen of a player only needs the link.
function withFeed(ctx) {
  const {tag,field,input,button,form}=ctx;
  return {feedStatus(){},showFeed(url) {
    const link=input(url,256);
    link.readOnly=true;
    link.onclick=()=>link.select();
    form.replaceChildren(tag("h3","Player labels for OBS"),tag("p","Add a Browser Source at 880 × 130 in OBS and paste this link. Keep Front Office and Stream Helper open."),
      field("Private link on this computer",link),tag("small","Do not show this link on stream. Closing the app stops the labels."),
      button("Done",()=>form.replaceChildren()));
  },...ctx};
}

export function nextGame(ctx,league) {
  const {tag,group,button,table,invoke,message}=ctx;
  const root=group("sd-detail");
  let view;
  try {view=readLeague(league);}
  catch (e) {
    root.append(tag("h3","Your next game"),tag("p",e.message));
    return root;
  }
  if (!memory.has(view.id)) memory.set(view.id,{});
  const mine=memory.get(view.id);
  const against=g=>{
    const other=opponentOf(view,g);
    return !other ? "Opponent not decided yet" : g.home===view.me.id ? other.name+" at your place" : "at "+other.name;
  };
  const choose=id=>{mine.gameId=id;draw();root.scrollIntoView({block:"start"});tellCheck();};

  function matchupButton(text) {
    const file=tag("input");
    file.type="file";
    file.hidden=true;
    file.accept=".json,application/json";
    file.onchange=()=>ctx.act(async()=>{
      const [chosen]=file.files;
      file.value="";
      if (!chosen) return;
      if (chosen.size>128*1024*1024) throw Error("This file is too large for a matchup file.");
      let doc;
      try {doc=JSON.parse(await chosen.text());}
      catch {throw Error("This is not a matchup file. Choose the file Matchup.json that the organizer sent you.");}
      await openMatchup(doc);
    });
    return group("lm-file",button(text,()=>file.click()),file);
  }

  async function openMatchup(doc) {
    const {matchup}=await readDesigns(doc);
    const g=matchupGame(view,matchup.lineup);
    storeMatchups(view.id,savedMatchups(view).set(g.id,matchup));
    mine.gameId=g.id;
    draw();
    tellCheck();
    message("Opened the matchup for "+gameLabel(g)+".");
  }

  async function put(lineup,agreed=[]) {
    const args={rosters:rosterFiles(lineup),agreed};
    let done=await invoke("put_rio_rosters",args);
    if (!done) {
      message("Choose Rio's user folder. In Rio, File → Open User Folder shows where it is.");
      if (!await invoke("choose_rio_folder")) return message("No folder chosen. Nothing was written.");
      tellCheck();
      done=await invoke("put_rio_rosters",args);
      if (!done) throw Error("Front Office does not know Rio's user folder yet. Choose it in the setup check, then try again.");
    }
    if (done.questions.length) return ask(lineup,done.questions,agreed);
    ctx.form?.replaceChildren();
    mine.written={gameId:lineup.gameId ?? shownGame(view).id,rosters:JSON.stringify(args.rosters),files:done.written};
    draw();
    tellCheck();
    message("Both rosters are in Rio's folder. Now open Rosters in Rio, or select Refresh there.");
  }

  function ask(lineup,questions,agreed) {
    const clubs=separateNames(lineup);
    const parts=questions.map(q=>{
      const side=sides.map(s=>clubs[s]).find(s=>s.teamId.replaceAll("-","")===q.id);
      const rows=rioDifferences(q.inRio,side);
      return group("sd-detail",tag("strong",side.displayName),tag("p",q.kind==="other" ?
        "Rio already has another roster with this name. It is not the one from this league. With two of them, you could not tell them apart in Rio. To keep yours, select Cancel, give it another name in Rio and try again." :
        "This roster in Rio is not the one that Front Office wrote. Maybe you changed it in Rio."),
        rows.length ? table(["","In Rio now","New"],rows) : tag("p","The lineup is the same. Something else in the file is different."));
    });
    ctx.prompt(questions.length>1 ? "Replace these rosters in Rio?" : "Replace this roster in Rio?",[...parts,
      tag("small","Nothing is written yet. Front Office keeps a copy of what it replaces, in the folder “Replaced by Front Office” inside Rio's Rosters folder.")],
    "Replace",()=>put(lineup,[...agreed,...questions.map(q=>q.answer)]));
  }

  function empty(status) {
    if (status==="no-schedule") return ["The league has no schedule yet.","The organizer adds the games and publishes them. Select Refresh later to see them here."];
    if (status==="none-for-club") return ["Your club has no games on the schedule yet.","Ask the organizer if you expected one."];
    const others=view.games.some(g=>!g.result);
    return ["All games of "+view.me.name+" are played. Your record: "+recordText(view,view.me.id)+".",
      others ? "Other clubs still have games. If you are in the playoffs, the organizer adds your games later." :
        "The season is over, unless the organizer adds more games."];
  }

  function written(lineup) {
    const w=mine.written;
    if (!w || w.gameId!==shownGame(view).id) return [];
    if (w.rosters!==JSON.stringify(rosterFiles(lineup)))
      return [group("sd-warn",tag("b","The lineups are not the ones you put in Rio"),tag("p","Select Put rosters in Rio again."))];
    const words={new:"new",updated:"replaced",unchanged:"was already there, nothing changed"};
    return [group("sd-reserve",tag("b","In Rio's Rosters folder"),
      ...w.files.map(f=>tag("p",f.name+": "+(words[f.state] ?? "written")+". File: "+f.file+(f.copy ? ". The old one is kept as "+f.copy : "")+".")),
      tag("p","Next, in Rio: select Rosters in the toolbar. If that window is open already, select Refresh. An open lobby gets the new lineups too."))];
  }

  function lineups(g,matchup) {
    const website=websiteLineup(view,league.rosters,g);
    const open=matchupButton(matchup ? "Open another matchup file…" : "Open matchup file…");
    if (matchup) {
      const {lineup}=matchup;
      const rows=matchupDifferences(view,g,website.lineup,lineup);
      const notice=group("sd-reserve",tag("b","These are the confirmed lineups for this game"),
        tag("p","They come from the organizer's matchup file. Play with exactly these."),
        ...(rows.length ? [tag("p","The league website shows something else. That is normal if a club changed its lineup. The matchup file counts."),
          table(["","League website","Matchup file"],rows)] : [tag("p",website.lineup ? "The league website shows the same lineups." :
            "The website has no complete lineups to compare.")]));
      const tables=[lineupTables(ctx,lineup,{ids:false}),legend()];
      if (lineup.startMethod!=="rosters") return [notice,...tables,group("sd-warn",tag("b","This game does not start from rosters"),
        tag("p","The organizer chose another way to start it. Do not put rosters in Rio for it. Close this window, select Front Office, then Open matchup… and choose the same file. The steps are there.")),open];
      return [notice,...tables,...copyNotice(ctx,lineup),
        group("lm-actions",button("Put rosters in Rio",()=>put(lineup),"lm-primary"),open),...written(lineup),
        quickGuide(ctx,lineup,{putsRosters:true}),
        tag("h3","After the game"),tag("p",lineup.rehearsal ? "This is a practice game. It does not change the standings." :
          "Save your result and send the file to the organizer. Both players do this. Without both files, the game does not count."),
        receiver(withFeed(ctx),matchup,watchStart,obsSource)];
    }
    const {lineup,problems}=website;
    const notice=group("sd-warn",tag("b","These are not the confirmed lineups yet"),
      tag("p","The website shows each club's lineup of today. The organizer confirms the lineups for every game and sends you a matchup file. For a result that counts, you need that file. Ask the organizer if you do not have it."));
    if (!lineup) {
      for (const {club,problem} of problems) notice.append(tag("p",problem==="missing" ? "Front Office loads the lineups of your next opponents only. "+club.name+" are not among them yet. The matchup file has both lineups." :
        problem==="incomplete" ? "The lineup of "+club.name+" is not complete on the website." :
        "Front Office cannot read the lineup of "+club.name+" from the website. Tell the organizer."));
      return [notice,group("lm-actions",open)];
    }
    const stars=starNotes(view,g,lineup);
    if (stars.length) notice.append(tag("p","The Superstars will still change. A club gets them for lost games in the series. "+stars.join(" ")));
    return [notice,group("lm-actions",open),lineupTables(ctx,lineup,{ids:false}),legend(),...copyNotice(ctx,lineup),
      group("lm-actions",button("Put rosters in Rio",()=>put(lineup),"lm-primary")),...written(lineup),
      tag("small","You can practice with these rosters. For the real game, open the matchup file first and put the rosters in again."),
      quickGuide(ctx,lineup,{putsRosters:true}),
      tag("h3","After the game"),tag("p","Both players save a result file here and send it to the organizer. The button for it appears when you open the matchup file. Open it before the first pitch.")];
  }
  const legend=()=>tag("small","The order is the batting order. C is the captain, ★ is a Superstar. B/T is the batting and the throwing hand: R for right, L for left.");

  function draw() {
    const {open,status}=openGames(view);
    if (!open.length) {
      const [title,next]=empty(status);
      return root.replaceChildren(tag("h3","Your next game"),tag("strong",title),tag("p",next));
    }
    const g=shownGame(view),other=opponentOf(view,g),first=open[0];
    const crest=club=>ctx.crest ? ctx.crest({abbreviation:club.code,primaryColor:club.primaryColor,secondaryColor:club.secondaryColor}) : tag("b",club.code);
    const parts=[tag("h3",g===first ? "Your next game" : "The game you chose")];
    if (g!==first) parts.push(group("lm-actions",tag("span","By the schedule, "+gameLabel(first)+" is next."),button("Back to that game",()=>choose(null))));
    parts.push(group("lm-game",group("sd-info",tag("small",gameLabel(g)),tag("strong",against(g))),
      group("lm-pair",...sides.map(side=>view.clubs.get(g[side])).filter(Boolean).flatMap((club,i)=>i ? [tag("b","at"),crest(club)] : [crest(club)]))));
    const facts=gameFacts(view,g).map(([name,text])=>group("sd-info",tag("b",name),tag("span",text)));
    parts.push(group("sd-pair",...facts));
    const before=seriesScore(view,g)?.earlier ?? [];
    if (before.length) parts.push(group("sd-warn",tag("p",(before.length===1 ? "Game "+before[0].series.game+" of this series has" :
      "Games "+before.map(x=>x.series.game).join(" and ")+" of this series have")+" no result on the website yet. The organizer has to record the games of a series in order.")));
    if (view.version && !rioVersions[view.version].quickMatch) parts.push(group("sd-warn",
      tag("p","Your league plays with Rio "+view.version+". Rosters in Rio need Rio 2.3.2. Ask the organizer how your games start.")));
    if (!other) parts.push(tag("p","As soon as the opponent is known, both lineups and the steps are here. Select Refresh later."));
    else parts.push(...lineups(g,savedMatchups(view).get(g.id)));

    const rest=open.filter(x=>x!==g);
    if (rest.length) {
      const row=x=>{
        const line=group("lm-game",group("sd-info",tag("small",gameLabel(x)),tag("span",against(x))));
        if (opponentOf(view,x)) line.append(button("Show this game",()=>choose(x.id)));
        return line;
      };
      parts.push(tag("h3","Your other open games"),tag("p","You can play them in another order if the organizer agrees."),...rest.slice(0,5).map(row));
      if (rest.length>5) {
        const more=tag("details");
        more.append(tag("summary","Show "+games(rest.length-5)+" more"),group("sd-detail",...rest.slice(5).map(row)));
        parts.push(more);
      }
    }
    root.replaceChildren(...parts);
  }
  // With another Rio folder, what was written is not there.
  let seen=false;
  const moved=()=>{
    if (!root.isConnected) return seen && window.removeEventListener("rio-folder-changed",moved);
    if (!mine.written) return;
    delete mine.written;
    draw();
  };
  window.addEventListener("rio-folder-changed",moved);
  requestAnimationFrame(()=>{seen=true;});
  draw();
  return root;
}
