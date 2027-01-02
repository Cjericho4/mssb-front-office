import {finalScore} from "./season-final.mjs";
import {readDesigns,shareDesigns} from "./season-share.mjs";
import {receiver} from "./season-receiver.mjs";
import {creditStatement,reconcileProofs} from "./season-proof.mjs";
import {discardAttempt,linkGame} from "./season-live.mjs";
import {positions} from "./rio-roster.mjs";
import {club,stadiums} from "./league-book.mjs";
import {addSeries,scheduleSeason,seriesStandings,reviewPitching} from "./season-series.mjs";
import {stockLogos,recordStockGame,rosterPack} from "./stock-results.mjs";
import {startingHud,ensureBootSupported} from "./stock-hud.mjs";
import {copyNotice,copyWarnings,matchNotice,quickGuide} from "./season-quick.mjs";
import {loadStockArt,drawArt} from "./season-art.mjs";
import {rioVersions,defaultRio,isTestBuild} from "./rio-versions.mjs";
import {sides,makeLineup,saveSnapshot,currentLineup,validateSnapshots} from "./season-match.mjs";

const id=t=>t.league.teamId;
const num=items=>items.map((item,i)=>[i,item]);
const recap=g=>g.result ? g.result.away+" – "+g.result.home : "at";
const menu=l=>l.startMethod==="menu";
const fromRosters=l=>l.startMethod==="rosters";
const startName=l=>menu(l) ? "Rio menus · pilot" : fromRosters(l) ? "Quick Match" : "Fast Reset";
const phase=l=>(l.rehearsal ? "Rehearsal" : "Mode "+l.tagSetId)+" · "+startName(l)+" · Rio "+l.version;

export function drawTable({page,book,tag,table,group,crest}) {
  page.append(tag("h2","Regular season"),tag("p","Rank by wins, then head-to-head wins and run differential. The differential counts up to ten runs per game. Head-to-head requires the full series against every tied club."));
  const rows=seriesStandings(book);
  if (!rows.length) return page.append(tag("p","Add a club in Clubs."));
  page.append(table(["Rank","Club","W","L","H2H","Diff","Runs","Allowed"],rows.map(r=>[
    (r.tied ? "T" : "")+r.rank,group("lm-pair",crest(r.team),tag("strong",r.team.displayName)),r.wins,r.losses,
    r.headToHead ?? "—",r.differential,r.scored,r.allowed
  ])));
  page.append(tag("small","Keep unresolved ties with the commissioners. Rehearsals and playoff games do not affect these standings."));
}

/** Both lineups side by side. Players who look at their next game do not need the short IDs. */
export function lineupTables({group,table,tag},lineup,{ids=true}={}) {
  const lineups=group("sd-pair");
  for (const s of sides) {
    const t=lineup[s];
    lineups.append(group("sd-order",tag("strong",(s==="away" ? "Away" : "Home")+" · "+t.displayName),
      // A lineup from the league website has no account, port and logo.
      ...(lineup.confirmed ? [tag("small",t.player+" · "+(t.port>3 ? "CPU" : "Port "+(t.port+1))+" · "+stockLogos[t.logo])] : []),
      table(["Bat","Player","Field","B/T"],t.players.map((p,i)=>[i+1,
        group("sd-info",tag("b",(p.number ? "#"+p.number+" " : "")+p.displayName+(p.captain ? " · C" : "")+(p.superstar ? " ★" : "")),
          tag("small",p.character+(ids ? " · "+p.playerId.slice(0,8) : ""))),positions[p.fieldingPosition],p.battingHand[0]+"/"+p.fieldingHand[0]]))));
  }
  return lineups;
}

function summary(ctx,lineup) {
  const {group,tag}=ctx;
  return group("sd-detail",tag("p",phase(lineup)+" · "+lineup.stadium+" · 9 innings · Star Skills "+
    (lineup.starSkills ? "on" : "off")+" · Mercy "+(lineup.mercy ? "on" : "off")),lineupTables(ctx,lineup));
}

function hashes({group,tag},pack) {
  return group("sd-hashes",...(pack.packSha256 ? [tag("b","Pack SHA-256"),tag("code",pack.packSha256)] : []),
    tag("b",pack.lineupSha256 ? "Lineup SHA-256" : "Starting HUD SHA-256"),tag("code",pack.lineupSha256 || pack.hudSha256));
}

// The flag stays with the game. The proof explains it and never replaces it.
function startProof({group,tag},{proof}) {
  return group("sd-detail",tag("strong","Loaded from HUD · Start checked"),
    tag("small","Both sides sent the same fresh opening, starting file, pack, 18 player rows and plays. Finish: "+
      (proof.finish==="mercy" ? "mercy rule" : "full length")+"."),
    tag("small","Front Office cannot check who sent each file."),
    tag("b","Starting HUD SHA-256"),tag("code",proof.hudSha256),tag("b","Credit ID"),tag("code",proof.creditId));
}

function streamCredit(ctx,g) {
  const {book,files,prompt,tag,invoke,form,button}=ctx;
  return files("Stream Helper credit…",2,docs=>{
    const statement=creditStatement(book,g,docs);
    prompt("Allow Stream Helper to count Rio "+statement.gameId+"?",[
      startProof(ctx,g.result),
      tag("p","This writes one private file on this computer. Only Stream Helper on this computer can use it, and only once. Rio’s own report for this game must also be on this computer."),
      tag("p","Check the result first. Front Office cannot take a credit back.")],
    "Write credit file",async()=>{
      const saved=await invoke("write_league_credit",{lineup:g.lineup,statement});
      form.replaceChildren(tag("h3",saved.created ? "Credit file written" : "This credit file already exists"),
        tag("p",saved.created ? "Stream Helper can now check Rio "+statement.gameId+"." : "Nothing changed. The first file stands."),
        tag("p","Start Stream Helper with PRSH_DESK_CREDIT_DIR set to this folder. Without that setting it refuses every game loaded from a HUD."),
        tag("code",saved.folder),tag("small","Do not share, move or edit this folder. It holds the private key for this computer."),
        button("Close",()=>form.replaceChildren()));
    });
  });
}

function reviewArt({tag,group},lineup,art) {
  const area=tag("details");
  area.open=true;
  area.append(tag("summary","Check duplicate players · original art layers"),
    tag("small","Match each number and batting slot to its artwork. These are flat source PNGs. Check the appearance in Rio before play."));
  const grid=group("sd-preview");
  const players=sides.flatMap(s=>lineup[s].players);
  for (const s of sides) for (const [i,p] of lineup[s].players.entries()) {
    if (!players.some(q=>q!==p && q.sourceCharId===p.sourceCharId)) continue;
    const name=(p.number ? "#"+p.number+" " : "")+p.displayName;
    const card=group("sd-detail",tag("strong",name),tag("small",lineup[s].abbreviation+" · Bat "+(i+1)+" · "+p.character+" · "+p.playerId.slice(0,8)));
    const layers=art[p.playerId];
    for (const [scope,files] of [["Team",[layers.kit,layers.kitOverlay]],["Player",[layers.individual,layers.playerOverlay]]]) {
      const strip=group("sd-layers");
      for (const [file,data] of files.flatMap(layer=>Object.entries(layer || {}))) {
        const img=tag("img");
        img.alt=img.title=name+" · "+scope+" · "+file;
        img.loading="lazy";
        img.src="data:image/png;base64,"+data;
        strip.append(img);
      }
      card.append(tag("small",scope+(strip.childElementCount ? "" : " · No layer")),strip);
    }
    grid.append(card);
  }
  area.append(grid);
  area.hidden=!grid.childElementCount;
  return area;
}

function textureSetup({tag,button},lineup,result) {
  const info=tag("details");
  info.append(tag("summary","League textures · 65 lines · "+(lineup.rehearsal ? "Private test" : "Mode owner approval required")));
  info.append(tag("p","Pack verification includes the texture code. Set this pack first in Rio’s baseball texture manager. Disable previous League packs. Enable Load Custom Textures and apply the changes."),
    tag("small","Texture code SHA-256"),tag("code",result.hookSha256));
  if (lineup.rehearsal && result.rehearsalCode) {
    const box=tag("textarea");
    box.readOnly=true;
    box.rows=5;
    box.cols=22;
    box.setAttribute("aria-label","Private texture code");
    box.value=result.rehearsalCode;
    const status=tag("span");
    status.setAttribute("role","status");
    info.append(tag("p","For No Game Mode only. Add one code in Rio’s Gecko Codes list for Mario Superstar Baseball. Paste all 65 lines. Disable earlier texture codes and enable this one. Close Rio to save the settings."),
      box,button("Copy 65 lines",async()=>{
        try {
          await navigator.clipboard.writeText(box.value);
          status.textContent=" Copied.";
        } catch {
          box.focus();
          box.select();
          status.textContent=" Selected. Use your system’s Copy command.";
        }
      }),status);
  } else info.append(tag("p","Confirm the exact code with the mode owner. Never add personal codes to an official mode."));
  return info;
}

function showBuild(ctx,l,result,designs) {
  const {panel,form,tag,group,button,table}=ctx;
  const rows=sides.flatMap(s=>l[s].players.map((p,i)=>[l[s].abbreviation+" "+(i+1),
    (p.number ? "#"+p.number+" " : "")+p.displayName]));
  const cells=result.coverage.map((c,i)=>[...rows[i],c.near,c.far,c.fallback_near+c.fallback_far]);
  form.replaceChildren(tag("h3",result.packName+" · "+result.files+" PNGs"),tag("p",result.folder),
    tag("b",result.duplicateLooks===false ? "Check every player before sharing." : "Review only. Resolve identical looks before installing or sharing."),
    hashes(ctx,result),textureSetup(ctx,l,result),tag("p","Compare both full hashes with the other streamer. Share only Matchup.json or original designs that you have permission to distribute. Keep disc textures private."),
    tag("p",result.installation || "Close Rio and follow README.txt in the new folder. Each streamer needs the same texture code, an active pack and Stream Helper. Keep previous HUD files backed up."),
    group("sd-warn",...result.warnings.map(w=>tag("p",w))),
    ...(designs ? [reviewArt(ctx,l,designs)] : []),
    table(["Slot","Player","Near","Far","Originals"],cells),button("Close report",()=>form.replaceChildren()));
  if (designs && result.duplicateLooks===false &&
    Object.values(designs).some(d=>d.kitOverlay || d.playerOverlay)) {
    const save=button("Save matchup with original designs…",()=>{
      const permission=tag("input");
      permission.type="checkbox";
      ctx.prompt("Share only original designs",[
        tag("p","The file contains both rosters, Rio names, game settings and original overlays. It excludes your ISO, replacement textures and the built pack. Give this file to the two streamers."),
        ctx.field("I can distribute every overlay. None contains game art or edited copies of it.",permission)],
      "Save designs…",async()=>{
        const doc=shareDesigns(l,result,designs,permission.checked);
        const path=await ctx.invoke("save_stock_art",{json:JSON.stringify(doc)});
        if (path) {
          form.replaceChildren();
          ctx.message("Saved "+path+". Both streamers can use Open matchup to rebuild from this file.");
        }
      });
    },"lm-primary");
    form.querySelector(".sd-hashes").after(save);
  }
  panel.scrollTop=0;
}

async function build(ctx,lineup,expected,game,received,install=false) {
  const {book,invoke,commit,message}=ctx;
  if (!menu(lineup)) ensureBootSupported(lineup);
  message(install ? "Choose your clean USA ISO and then your active Rio user folder." :
    "Choose your clean USA ISO, then a destination folder. The original disc and Rio files stay unchanged.");
  const hud=menu(lineup) ? null : startingHud(lineup);
  const art=received ?? await loadStockArt(lineup,game ? book : null);
  const result=await invoke(install ? "install_stock_matchup" : "build_stock_matchup",{input:{lineup,hud,art,
    expectedPackSha256:expected?.packSha256 ?? null,...(menu(lineup) ? {expectedLineupSha256:expected?.lineupSha256 ?? null} :
      {expectedHudSha256:expected?.hudSha256 ?? null})}});
  if (!result) return message("Export canceled.");
  const {packSha256,hudSha256,lineupSha256}=result;
  if (game) {
    const revised={...game};
    if (result.duplicateLooks===false) revised.pack=menu(lineup) ? {packSha256,lineupSha256} : {packSha256,hudSha256};
    else delete revised.pack;
    const next={...book,games:book.games.map(g=>g===game ? revised : g)};
    try {
      await commit(next,revised.pack ? "Local export saved. Review the artwork coverage before play." :
        "Review only. Give every copy of the same character a different look. This export cannot be linked.");
    } catch (e) {
      showBuild(ctx,lineup,result);
      throw Error("Export written, but the season could not save its fingerprints. "+(e.message || e));
    }
  } else message("Both fingerprints match the received file.");
  showBuild(ctx,lineup,result,game ? art : null);
}

// Rio gets the clubs from the two rosters, so there is nothing to build or install here.
async function saveMatchup(ctx,lineup,game) {
  const {book,invoke,commit,message}=ctx;
  const pack=rosterPack(lineup);
  const path=await invoke("save_stock_art",{json:JSON.stringify({format:"mssb-stock-matchup-v1",lineup,...pack})});
  if (!path) return message("Save canceled.");
  await commit({...book,games:book.games.map(g=>g===game ? {...game,pack} : g)},
    "Saved "+path+". Give this file to both players. They select Open matchup… and follow the steps there.");
  ctx.form.replaceChildren(quickGuide(ctx,lineup),ctx.button("Close",()=>ctx.form.replaceChildren()));
}

export async function watchStart(ctx,lineup,pack) {
  const {tag,form,message,invoke}=ctx;
  const cancel=tag("button","Stop watching");
  cancel.type="button";
  let stopped=false;
  cancel.onclick=async()=>{
    cancel.disabled=true;
    stopped=true;
    try {await invoke("cancel_rio_watch");}
    catch(e) {message(e?.message || String(e),true);cancel.disabled=false;}
  };
  const status=tag("p","Select the Rio folder and wait for verification before throwing the first pitch.");
  status.setAttribute("role","status");
  const onReady=new window.__TAURI__.core.Channel();
  onReady.onmessage=()=>{
    if (!stopped) status.textContent=(fromRosters(lineup) ? "Rio folder found and lineup checked." : "Files verified.")+" Watching for the first pitch for 15 minutes. Play in Rio now.";
  };
  form.replaceChildren(tag("h3","Watch for the first pitch"),status,
    tag("p",fromRosters(lineup) ? "Now start the Quick Match in Rio. Both players must compare the hash." :
      "Check that the matching pack is active in Rio. Both streamers must compare both hashes."),
    hashes(ctx,pack),cancel);
  try {
    const data=await invoke("watch_rio_start",{lineup,onReady,hudSha256:pack.hudSha256 ?? null,lineupSha256:pack.lineupSha256 ?? null,packSha256:pack.packSha256 ?? null});
    if (!data || stopped) {
      message("Watch canceled. No game linked.");
      return null;
    }
    return data.hud;
  } finally {
    form.replaceChildren();
  }
}

export function obsSource(ctx,lineup,liveId) {
  const {button,tag,prompt,invoke,feedStatus,showFeed}=ctx;
  return button("OBS player labels…",()=>prompt("Connect to the local Stream Helper",[
    tag("p","Use Scoreboard 1 on this computer. Select the same Rio user folder again. Front Office checks the pitcher and batter directly against the local game."),
    tag("p","Start a private read-only URL for OBS on this computer. The page includes the roster and Rio display names. Anyone with this link on your computer can view it."),
    tag("small","Starting replaces this app’s other active OBS link. Keep both apps open. Stop labels from the sidebar after play.")],
  "Start OBS labels…",async()=>{
    const url=await invoke("start_league_feed",{lineup,liveId});
    if (!url) return;
    feedStatus(url);
    showFeed(url);
  }));
}

export async function receiveMatchup(ctx,doc) {
  const {page,button,tag,draw,panel,form,group}=ctx;
  const {matchup,art}=await readDesigns(doc);
  const {lineup}=matchup;
  form.replaceChildren();
  if (fromRosters(lineup)) {
    page.replaceChildren(tag("h2","Received matchup"),summary(ctx,lineup),hashes(ctx,matchup),
      tag("p","Check your Rio name, team, batting order and positions. If something is wrong, ask the organizer for a new matchup file."),
      quickGuide(ctx,lineup),group("lm-actions",button("Back to Front Office",draw)),receiver(ctx,matchup,watchStart,obsSource));
    panel.scrollTop=0;
    return;
  }
  page.replaceChildren(tag("h2","Received matchup"),summary(ctx,lineup),hashes(ctx,matchup),
    tag("p",art ? "This matchup includes original overlays. Check both lineups, then build with your clean USA ISO. Your local artwork library stays unchanged." :
      "Verify your lobby name, port, team, batting order and positions. Select your local artwork below. A mismatch stops the build."),
    group("lm-actions",button("Verify and install…",()=>{
      const ready=tag("input");
      ready.type="checkbox";
      ctx.prompt("Install this matchup in Project Rio?",[
        tag("p","In Rio, use File → Open User Folder to find your profile. Close Rio. Choose your clean disc, then the user folder. Both hashes must match before installation."),
        tag("p",menu(lineup) ? "Menu pilot. Install the pack only. Keep your existing HUD. Start from the regular menus, select both approved lineups and press Y to set the indicated Stars. Check both hands, logos and captains." :
          "Front Office adds the verified pack and replaces HudFiles/hud.json after backing up any previous file. It leaves your settings alone. Activate the new pack in Rio and disable other matchup packs."),
        ctx.field("Rio is closed. I have saved my last result and confirmed the slot code with the organizer.",ready)],
      "Verify and install",()=>{
        if (!ready.checked) throw Error("Confirm that the game has ended and Rio is closed.");
        return build(ctx,lineup,matchup,null,art,true);
      });
    },"lm-primary"),button("Rebuild and compare…",()=>build(ctx,lineup,matchup,null,art)),button("Back to Front Office",draw)));
  if (art) page.insertBefore(reviewArt(ctx,lineup,art),page.lastElementChild);
  page.append(receiver(ctx,matchup,watchStart,obsSource));
  if (!art) drawArt({...ctx,book:null,lineup,chosen:lineup.away.teamId});
  panel.scrollTop=0;
}

function configure(ctx,g) {
  const {book,prompt,field,picker,group,tag,commit,input}=ctx;
  const old=g.lineup;
  const v=book.venues[g.venueTeam];
  const shared=!g.playoff && g.gameNumber===3 && book.venues[g.away]?.kind!=="flex" &&
    book.venues[g.away]?.stadium===book.venues[g.home]?.stadium;
  const mode=picker([["test","Offline rehearsal"],["league","Approved league mode"]],old && !old.rehearsal ? "league" : "test");
  const method=picker([["file","Fast Reset"],["menu","Rio menus · pilot"],["rosters","Quick Match"]],old?.startMethod ?? "file");
  const version=picker(Object.keys(rioVersions).map(v=>[v,v]),old?.version ?? defaultRio);
  const methodNote=tag("p");
  method.onchange=()=>{
    // An old lineup for the private test build keeps its version. Everybody else needs a release with Quick Match.
    for (const option of version.options) option.disabled=method.value==="rosters" && !rioVersions[option.value].quickMatch &&
      !(isTestBuild(old) && option.value===old.version);
    if (version.selectedOptions[0]?.disabled) version.value=defaultRio;
    methodNote.textContent=method.value==="rosters" ?
      "Rio starts a new game from two saved rosters. Both players need Rio 2.3.2. In an approved league mode, the mode needs the tag “Quick Match Allowed” (ID 428). Ask whoever manages the mode. Without the tag Rio says “This Game Mode doesn't allow Quick Match.” Each club needs a captain. Logo, hands and Superstars come from the rosters. There is no pack, texture code or starting HUD, and all copies of a character look the same." :
      method.value==="menu" ?
      "Menu pilot. The mode must support duplicate selection, model loading and slot tags. Enter the approved teams in Rio and set Stars with Y. Choose the actual team logos. No starting HUD will be written." :
      "Fast Reset starts from the verified file. Superstars need Rio 2.3.2 this way: Rio 2.3.0 starts them without their bonus. Nobody has tested Stars after a Fast Reset in a game yet. Check them before the first pitch.";
  };
  method.onchange();
  const modeId=input(old && !old.rehearsal ? old.tagSetId : "",10);
  const stadium=picker(stadiums.map(n=>[n,n]),old?.stadium ?? v?.stadium);
  stadium.disabled=!shared && v?.kind!=="flex";
  if (stadium.disabled && v?.stadium) stadium.value=v.stadium;
  const toggle=val=>picker([[1,"On"],[0,"Off"]],val ? 1 : 0);
  const skills=toggle(old?.starSkills ?? true),mercy=toggle(old?.mercy ?? false);
  const widgets={};
  const panels=sides.map(s=>{
    const t=club(book,g[s]);
    const local=old?.[s];
    const player=input(local?.player==="CPU" ? t.player : local?.player ?? t.player,30);
    const port=picker([[0,"P1"],[1,"P2"],[2,"P3"],[3,"P4"],[5,"CPU"]],local?.port ?? (s==="away" ? 0 : 1));
    const logo=picker(num(stockLogos),local?.logo ?? 0);
    port.onchange=()=>{player.disabled=port.value==="5";};
    port.onchange();
    widgets[s]={player,port,logo};
    return group("sd-detail",tag("b",(s==="away" ? "Away" : "Home")+" · "+t.league.displayName),
      group("lm-actions",field("Exact Rio name",player),field("Controller",port)),field("Rio logo",logo));
  });
  mode.onchange=()=>{
    modeId.disabled=mode.value==="test";
    for (const {port} of Object.values(widgets)) port.options[4].disabled=!modeId.disabled;
  };
  mode.onchange();
  const fields=[
    tag("b","Host "+club(book,g.host).league.displayName+" · Stadium owner "+club(book,g.venueTeam).league.displayName),
    tag("p","Match the lobby controller order. P1 is controller 1. The host and the home team can differ. P1 must be a person. Use CPU only against P1 in rehearsal."),
    group("sd-pair",...panels),group("lm-actions",field("Game type",mode),field("Mode ID",modeId),field("Stadium",stadium)),
    group("lm-actions",field("Rio version",version),field("Start game",method),field("Star Skills",skills),field("Mercy",mercy)),methodNote,
    tag("small","Nine innings. Both players need the Rio version you choose here. Confirm the mode ID and game settings with the commissioner. Tagged human matches can post game data after the first event. Confirm a nonposting route before any private test. Stream Helper can send both names and the mode to Rio for a stats lookup.")];
  if (shared) fields.push(tag("p","Shared park in Game 3. Select the agreed stadium or the result of the Rio lobby draw before you confirm."));
  prompt("Set up "+g.round,fields,"Review both teams",()=>{
    const rehearsal=mode.value==="test";
    if (!rehearsal && !/^[1-9]\d*$/.test(modeId.value)) throw Error("Enter the approved Rio game mode ID.");
    function controls({port,logo,player}) {
      return {port:+port.value,logo:+logo.value,player:port.value==="5" ? "CPU" : player.value.trim()};
    }
    const {lineup,warnings}=makeLineup(book,g,{away:controls(widgets.away),home:controls(widgets.home),
      version:version.value,tagSetId:rehearsal ? -1 : +modeId.value,starSkills:skills.value==="1",mercy:mercy.value==="1",
      stadium:stadium.value,agreed:shared,rehearsal,...(method.value==="file" ? {} : {startMethod:method.value})});
    const review=[summary(ctx,lineup),tag("p","Confirm both batting orders and the identity of every duplicate. Changing a field position does not change that identity.")];
    const verified=tag("input");
    verified.type="checkbox";
    if (!rehearsal) review.push(field("I verified the mode, approved slot code, stadium, controller assignments and scoring policy with the organizer.", verified));
    if (fromRosters(lineup)) review.push(...copyNotice(ctx,lineup));
    if (old) review.push(tag("p","This replaces the previous lineup and its fingerprints. Keep the previous lineup if you already played that game."));
    if (!lineup.startMethod) try {ensureBootSupported(lineup);} catch(e) {review.push(tag("p",e.message,"sd-warn"));}
    if (warnings.length) review.push(tag("small",warnings.join(" ")));
    prompt("Confirm "+g.round,review,"Confirm lineup",()=>{
      if (!rehearsal && !verified.checked) throw Error("Confirm the official game settings and data policy before saving.");
      return commit(saveSnapshot(book,g,lineup),fromRosters(lineup) ? "Lineup saved. Save the matchup for the two players next." : "Lineup saved. Check artwork before building the local pack.");
    });
  });
}

function readGame(ctx,g,finished) {
  const {book,button,files,tag,prompt,commit,invoke}=ctx;
  const use=({hud,report})=>{
    if (finished) return importResult(ctx,g,[hud,report]);
    const next=linkGame(book,g,hud);
    prompt("Link live game "+hud.GameID+"?",[
      tag("p","Both streamers must confirm this game ID and both hashes. Rio cannot tell two identical characters apart if the wrong artwork is loaded."),
      ...(fromRosters(g.lineup) ? matchNotice(ctx,g.lineup,hud["Away Roster 0"]["Player ID"] ? "playerId" : "battingOrder") : []),
      hashes(ctx,g.pack)],"Link game",()=>commit(next,"Live game linked. Keep the final decoded HUD and game report."));
  };
  const readFolder=async()=>{
    if (!finished) {
      const hud=await watchStart(ctx,currentLineup(book,g),g.pack);
      if (hud) use({hud});
      return;
    }
    const data=await invoke("read_rio_game",{finished});
    if (data) use(data);
  };
  const manual=finished ?
    files("Use two saved JSON files…",2,docs=>importResult(ctx,g,docs)) :
    files("Use a saved HUD…",1,([hud])=>use({hud}));
  return button(finished ? "Import result…" : "Link live game…",()=>prompt(finished ? "Record this game" : "Before the first play",[
    tag("p",finished ? "Use the Rio user folder before the next game. Front Office reads the final decoded HUD and the matching decoded report. Both files must refer to the same game." :
      (fromRosters(g.lineup) ? "Set up the Quick Match in Rio, but do not start it yet." : "Install and activate the confirmed matchup.")+" Start Stream Helper. Choose the Rio folder before the first pitch. Front Office will read the opening event. Then confirm the new game ID with your opponent."),
    tag("small","In Project Rio, select File → Open User Folder. The check reads only the decoded files and changes nothing."),manual],
  finished ? "Choose Rio folder…" : "Watch first pitch…",readFolder));
}

function stints({group,tag,table},game) {
  const rows=[];
  for (const side of sides) {
    const team=game.lineup[side];
    const order=game.pitching?.[team.teamId] || [];
    for (const stint of order) {
      const p=team.players.find(row=>row.playerId===stint.playerId);
      if (p) rows.push([team.abbreviation,(p.number ? "#"+p.number+" " : "")+p.displayName,stint.firstEvent ?? "—",stint.pitches ?? "—",stint.outs ?? "—"]);
    }
  }
  return rows.length ? group("sd-detail",tag("strong","Pitching order"),table(["Club","Pitcher","First event","Pitches","Outs"],rows)) : tag("small","Confirm pitcher order with the game record.");
}

function remoteResult(ctx,g) {
  const {book,files}=ctx;
  const count=sides.filter(side=>g.lineup[side].player!=="CPU").length;
  return files(count===2 ? "Compare both results…" : "Use practice result…",count,docs=>{
    const next=validateSnapshots(reconcileProofs(book,g,docs));
    reviewResult(ctx,g,next,count===2 ? "The two submitted records agree. Confirm that each came from its stated streamer." : "One local CPU practice record.");
  });
}

function importResult(ctx,g,docs) {
  const {book}=ctx;
  const report=docs.find(d=>d?.["Character Game Stats"]);
  const hud=docs.find(d=>d!==report);
  if (!report || !hud) throw Error("Choose the final decoded HUD and the decoded game report.");
  const next=validateSnapshots(recordStockGame(book,g.id,{report,hud}));
  reviewResult(ctx,g,next,"Local practice files only. This is a single report.");
}

function reviewResult(ctx,g,next,provenance) {
  const {book,tag,prompt,commit}=ctx;
  const recorded=next.games.find(item=>item.id===g.id);
  const result=recorded.result;
  const prior=book.games.filter(item=>item.seriesId===g.seriesId && item.gameNumber<g.gameNumber &&
    item.result && !item.result.rehearsal).sort((a,b)=>a.gameNumber-b.gameNumber);
  const findings=sides.map(s=>reviewPitching(recorded,g[s],prior));
  const errors=findings.flatMap(f=>f.errors);
  if (errors.length && !result.rehearsal) throw Error(errors.join(" "));
  const label=result.rehearsal ? "Practice only. Standings and player totals will stay unchanged." :
    "Verify the final Rio game ID against the game you played. Confirm the commissioner’s rulings before recording.";
  // An official game needs a word from both players where Rio's files cannot show an exchange.
  const open=!result.rehearsal && fromRosters(g.lineup) && result.matchedBy==="battingOrder" && copyWarnings(g.lineup).length>0;
  const asked=tag("input");
  asked.type="checkbox";
  prompt(g.lineup.away.abbreviation+" "+result.away+" – "+result.home+" "+g.lineup.home.abbreviation,[
    tag("p",g.round+" · Rio "+result.gameId+" · "+g.lineup.stadium+" · 18 matched slots"),
    tag("p",provenance),tag("p",label),...matchNotice(ctx,g.lineup,result.matchedBy),
    ...(open ? [ctx.field("Both players told me that these copies had the confirmed batting spots and positions in the lobby.",asked)] : []),...(result.proof ? [startProof(ctx,result)] : []),stints(ctx,recorded),tag("p","Confirm any fatigue exception and fielder swaps with both players."),
    ...findings.flatMap(f=>[...f.errors,...f.warnings]).map(text=>tag("small",text)),
    summary(ctx,g.lineup)],result.rehearsal ? "Save rehearsal" : "Record result",()=>{
      if (!open) return commit(next,label);
      if (!asked.checked) throw Error("Ask both players about the copies first. If they are not sure, do not record this game.");
      return commit({...next,games:next.games.map(x=>x===recorded ? {...x,result:{...result,orderConfirmed:true}} : x)},label);
    });
}

function newSeries(ctx) {
  const {book,option,picker,prompt,group,tag,commit,field}=ctx;
  const a=picker(book.teams.map(option)),b=picker(book.teams.map(option),id(book.teams[1]));
  const type=picker([[0,"Regular season"],[3,"Playoff · Best of 3"],[5,"Playoff · Best of 5"],[7,"Kingdom · Best of 7"]]);
  const week=picker([["Floating","Floating series"],...Array.from({length:6},(_,i)=>[i+1,"Week "+(i+1)])]);
  type.onchange=()=>{week.disabled=type.value!=="0";};
  prompt("Schedule a series",[group("lm-actions",field("Player 1",a),field("Player 2",b)),
    group("lm-actions",field("Series",type),field("Week",week)),tag("p","In regular Game 3, Player 1 hosts and bats first.")],
  "Continue",async()=>{
    const p1=a.value,p2=b.value;
    if (p1===p2) throw Error("Choose two different clubs.");
    if (type.value==="0") {
      if (book.games.some(g=>!g.playoff && [g.home,g.away].includes(p1) && [g.home,g.away].includes(p2)))
        throw Error("This regular-season series is already on the schedule.");
      return commit(addSeries(book,p1,p2,{week:week.value==="Floating" ? week.value : +week.value}),"Three games scheduled.");
    }
    const controls=Array.from({length:+type.value},(_,i)=>{
      const opts=[p1,p2].map(key=>option(club(book,key)));
      const pick=()=>picker(opts,i%2 ? p2 : p1);
      return {home:pick(),host:pick(),venueTeam:pick()};
    });
    prompt("Check the playoff rotation",[
      tag("p","Set each game to the commissioner’s schedule. Home bats second."),
      ...controls.map((r,i)=>group("lm-actions",tag("b","G"+(i+1)),field("Home",r.home),field("Host",r.host),field("Park owner",r.venueTeam)))],
    "Schedule playoffs",()=>commit(addSeries(book,p1,p2,{playoff:true,games:controls.map(r=>({
      away:r.home.value===p1 ? p2 : p1,home:r.home.value,host:r.host.value,venueTeam:r.venueTeam.value
    }))}),"Playoff series added."));
  });
}

export function drawSchedule(ctx,filters) {
  const {book,page,tag,button,group,commit,field,picker,prompt,option,crest,go}=ctx;
  if (!book.locked) return page.append(tag("h2","Schedule"),tag("p","Lock the completed draft to schedule games."),button("Open clubs",()=>go("Clubs")));
  const actions=group("lm-actions",button("Add series",()=>newSeries(ctx),"lm-primary"));
  if (book.teams.length===14 && !book.games.some(g=>!g.playoff)) actions.append(button("Schedule season",()=>prompt("Create all 91 series?",[
    tag("p","Each club plays two series per week for six weeks, plus one floating series.")],
    "Create 273 games",()=>commit(scheduleSeason(book),"Regular season scheduled."))));
  page.append(group("lm-row",tag("h2","Schedule"),actions));
  if (!book.games.length) return page.append(tag("p","Add the first series or enter all 14 clubs before locking to schedule the full league."));
  const round=g=>g.playoff ? "Playoffs" : g.week==="Floating" ? "Floating" : "Week "+g.week;
  const rounds=[...new Set(book.games.map(round))];
  const when=picker(rounds.map(r=>[r,r]),rounds.includes(filters.round) ? filters.round : rounds[0]);
  const team=picker([["","All clubs"],...book.teams.map(option)],club(book,filters.team) ? filters.team : "");
  const games=group("sd-detail");
  const abbr=id=>club(book,id).league.abbreviation;
  function render() {
    filters.team=team.value;
    filters.round=when.value;
    games.replaceChildren();
    for (const g of book.games.filter(g=>round(g)===when.value && (!team.value || [g.home,g.away].includes(team.value)))) {
      const a=club(book,g.away),h=club(book,g.home);
      const controls=group("lm-actions");
      const clinched=g.playoff && [g.away,g.home].some(key=>book.games.filter(x=>x.seriesId===g.seriesId &&
        x.gameNumber<g.gameNumber && x.result && !x.result.rehearsal &&
        (x.away===key ? x.result.away>x.result.home : x.result.home>x.result.away)).length>g.seriesLength/2);
      if (clinched) controls.append(tag("small","Series complete"));
      if (!g.result && !clinched) {
        if (!g.liveId) controls.append(button(g.lineup ? "Change lineup" : "Set up game",()=>configure(ctx,g),g.lineup ? "" : "lm-primary"));
        if (g.lineup) {
          if (!g.liveId) controls.append(fromRosters(g.lineup) ? button("Save matchup…",()=>saveMatchup(ctx,currentLineup(book,g),g),"lm-primary") :
            button("Build pack…",()=>build(ctx,currentLineup(book,g),g.pack,g),"lm-primary"));
          if (g.pack && !g.liveId && g.lineup.rehearsal) controls.append(readGame(ctx,g,false));
          if (g.pack && !g.lineup.rehearsal) controls.append(tag("small","Both streamers must use Open matchup → Capture opening, then Save result for organizer. Compare their two files here."));
          if (g.pack) controls.append(remoteResult(ctx,g));
          if (g.lineup.rehearsal && (g.liveId || !g.lineup.startMethod)) controls.append(readGame(ctx,g,true));
          if (g.liveId) controls.append(obsSource(ctx,g.lineup,g.liveId),button("Game aborted",()=>prompt("Unlink "+g.liveId+"?",[
            tag("p","Only abort an unfinished game. Front Office will reject this Rio game ID in this season. Restart with the confirmed lineup.")],
          "Confirm abort",()=>{
            return commit(discardAttempt(book,g),"Game ID discarded. Link the new start before play.");
          })));
        }
      }
      if (g.lineup) controls.append(button("View lineup",()=>{
        const {form,panel,table}=ctx;
        form.replaceChildren(summary(ctx,g.lineup));
        if (g.pack) form.append(hashes(ctx,g.pack));
        if (g.pack && !g.result && fromRosters(g.lineup)) form.append(quickGuide(ctx,g.lineup));
        if (g.result?.matchedBy) form.append(...matchNotice(ctx,g.lineup,g.result.matchedBy));
        if (g.result?.orderConfirmed) form.append(tag("p","The organizer asked both players about the order of the copies."));
        if (g.result) form.append(table(["Club","Batter","AB","H","HR","RBI","Outs","K"],g.result.lines.map(p=>[
          abbr(p.teamId),p.name,p.ab,p.hits,p.hr,p.rbi,p.outs,p.strikeouts])));
        if (g.result?.proof) form.append(startProof(ctx,g.result));
        if (g.result) form.append(stints(ctx,g),finalScore(ctx,g.lineup,g.result));
        form.append(button("Close",()=>form.replaceChildren()));
        panel.scrollTop=0;
      }));
      if (g.result?.proof) controls.append(streamCredit(ctx,g));
      if (g.result?.rehearsal) controls.append(button("Reset rehearsal",()=>prompt("Clear practice result?",[
        tag("p","Back up the season to keep this practice record. The scheduled game will remain available. This season will reject the old Rio game ID.")],
      "Clear rehearsal",()=>{
        return commit(discardAttempt(book,g),"Practice cleared. Start a new game before importing another result.");
      })));
      const same=x=>x.seriesId===g.seriesId;
      if (g.gameNumber===1 && !book.games.some(x=>same(x) && (x.result || x.lineup)))
        controls.append(button("Cancel series",()=>prompt("Remove the unplayed series?",[
          tag("p",a.league.displayName+" · "+h.league.displayName+" · "+g.seriesLength+" games")],
        "Remove series",()=>commit({...book,games:book.games.filter(x=>!same(x))},"Series removed."))));
      const v=book.venues[g.venueTeam];
      games.append(group("lm-game",group("sd-info",tag("small",g.round),
        group("lm-pair",crest(a.league),tag("b",recap(g)),crest(h.league)),
        tag("small","Host "+abbr(g.host)+" · "+(g.lineup?.stadium || v?.stadium || "Flex"))),
        g.lineup ? tag("b",phase(g.lineup)+(g.result ? " · Final"+(g.result.proof ? " · Loaded from HUD, start checked" : "") : g.liveId ? " · "+g.liveId : g.pack ? (fromRosters(g.lineup) ? " · Matchup saved" : " · Built") : " · Confirmed")) : tag("small",clinched ? "Not required" : "Awaiting lineup"),controls));
    }
    if (!games.childElementCount) games.append(tag("p","No games match this filter."));
  }
  team.onchange=when.onchange=render;
  render();
  page.append(group("lm-actions",field("Round",when),field("Club",team)),games,
    tag("p","For league play, link decoded.hud.json before the first play. Import the final decoded HUD and decoded game report together. Results from rehearsals stay out of the standings. Each streamer needs their own active texture pack and Stream Helper."));
}
