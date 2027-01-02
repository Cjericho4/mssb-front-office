// The checklist for a player who joined a league. src/setup_check.rs looks at the computer and changes nothing there.
// The league comes from a stranger's website: every value is checked here, and names are only ever shown as text.
import {rioVersions} from "./rio-versions.mjs";

const list=names=>names.length<2 ? names.join("") : names.slice(0,-1).join(", ")+" and "+names.at(-1);
const plain=x=>x!==null && typeof x==="object" && !Array.isArray(x) ? x : {};
// No line breaks, and nothing that turns the direction of the text around.
const name=(value,fallback)=>typeof value==="string" && value.replace(/[\p{C}\p{Zl}\p{Zp}]/gu,"").trim().slice(0,64) || fallback;

const quickVersions=Object.keys(rioVersions).filter(v=>rioVersions[v].quickMatch);
const folderHelp="In Rio, select File, then Open User Folder. The folder that opens is the one to choose here.";
const titleHelp="The top of Rio's window shows it, for example “Project Rio "+quickVersions[0]+"”. To update, select Help in Rio, then Check for Updates.";

/** The club of the player's next game without a result. Null if there is none. */
export function nextOpponent(league) {
  const games=plain(league.season).games;
  const game=Array.isArray(games) && games.find(g=>g && !g.result && (g.away===league.clubId || g.home===league.clubId));
  return game ? (game.away===league.clubId ? game.home : game.away) : null;
}

/**
 * The roster files of the next game, as the website has them: the player's own, then the opponent's if there is one.
 * "My next game" knows better if the player opened the organizer's matchup file: ctx.gameRosters() can return
 * the same shape with the confirmed lineups.
 */
export function leagueRosters(league) {
  const has=id=>typeof id==="string" && Object.hasOwn(plain(league.rosters),id) ? league.rosters[id] : null;
  const opponent=nextOpponent(league), theirs=opponent===league.clubId ? null : has(opponent);
  return {opponent:theirs && opponent,files:[has(league.clubId) ?? null,...(theirs ? [theirs] : [])]};
}

function clubName(league,id,fallback) {
  const clubs=plain(league.manifest).clubs;
  return name(Array.isArray(clubs) ? clubs.find(c=>c?.id===id)?.name : null,fallback);
}

function wantedRio(league) {
  const wanted=plain(plain(league.manifest).rio).version;
  return typeof wanted==="string" && /^[0-9A-Za-z_.+-]{1,24}$/.test(wanted) ? wanted : null;
}

// What a line can say:
//   ready    checked, and fine
//   todo     checked, and something has to be done
//   unsure   usually the app can check this, but not now
//   look     nobody but the player can see this
//   note     good to know
// copy is the same for the organizer. It never has names, paths or anything else from this computer or the website.
// A ready line has one short text, because it gets one row on the screen.
const line=(id,title,state,text,copy,actions=[])=>({id,title,state,text:[text].flat(),copy,actions});

function folderLine({folder,path,places}) {
  const title="Rio's folder";
  if (folder==="found") return line("folder",title,"ready",path ?? "","found",[["folder","Choose another folder…"]]);
  const found=places.map(p=>["place","Use this folder",p]);
  return line("folder",title,"todo",[
    folder==="gone" ? "The folder you chose is not there any more, or Rio does not use it. Choose it again." :
      "Front Office needs to know where Rio keeps your rosters and games. You only choose it once.",
    found.length ? "Found on this computer. If you use more than one Rio, check first: in Rio, select File, then Open User Folder." :
      folderHelp+" If Rio has no such folder yet, start Rio once.",
  ],folder==="gone" ? "the chosen folder is gone" : "not chosen yet",[...found,["folder",found.length ? "Choose another folder…" : "Choose Rio's folder…"]]);
}

function versionLine(league,inside) {
  const title="Rio's version", wanted=wantedRio(league);
  const good=wanted ? [wanted] : quickVersions, need="Rio "+good.join(" or ");
  const why=wanted ? "Your league plays with "+need+". Both players need the same version." :
    "Your league does not name a version. Front Office starts league games with "+need+".";
  if (wanted && !Object.hasOwn(rioVersions,wanted)) return line("version",title,"unsure",
    [why,"This Front Office does not know that version yet. Look for a newer Front Office."],"the league wants "+need+", which this Front Office does not know");
  const look=(state,first,copy)=>line("version",title,state,[first,why,titleHelp],copy+"; needed: "+need);
  if (!inside) return look("look","Look at it yourself.","not checked");
  const {state,version}=inside.lastGame, needsFolder=good.every(v=>rioVersions[v].quickMatch);
  // Rio makes the folder at every start since 2.3.2.
  if (needsFolder && !inside.rostersFolder) return look("todo","It looks like "+need+" has never been started here. Install it and start it once.",
    "no sign of this version on the computer");
  if (state==="none") return look("look","Look at it yourself. Front Office can only see it after your first game.","no game played yet");
  if (state!=="found") return look("unsure","Front Office could not read your last game. If a game is running, check again after it.","the last game could not be read");
  if (good.includes(version)) return line("version",title,"ready",
    "Your last game here was with Rio "+version+".","the last game was with Rio "+version);
  if (needsFolder && rioVersions[version]?.quickMatch===false) return look("unsure",
    "Your last game was with Rio "+version+". It looks like you have updated since then. Make sure.","the last game was with Rio "+version+", probably updated since");
  return look("todo","Your last game was with Rio "+version+". Get "+need+" before you play. This line changes after your next game.",
    "the last game was with Rio "+version);
}

const discTexts={
  none:["todo","Choose the disc file (.iso) that you play with in Rio. Front Office reads it once, which takes some seconds, and never changes it.","not chosen yet"],
  gone:["todo","The disc file is not where it was. Choose it again.","the chosen file is gone"],
  unchecked:["unsure","Checking your disc. This can take a minute on a slow drive.","still being checked"],
  original:["ready","","the original game"],
  changed:["todo","This is the USA game, but it was changed, or a part of the file is missing. Changes can be extra characters, for example. Rio 2.3.1 and later do not start a league game with it. Choose an unchanged copy, and use that one in Rio too.","USA, but changed or incomplete"],
  region:["todo","This disc is from another region. Rio's league games need the USA disc.","from another region"],
  other:["todo","This is a different game. Choose your Mario Superstar Baseball disc.","a different game"],
  packed:["unsure","Front Office can only check plain .iso files. This one is compressed, or it is not a disc. Rio can tell you: in a lobby with a Game Mode, “Modified game” next to your name means that you need another copy.","compressed, or not a disc image"],
  unread:["unsure","Front Office could not read this file. Close other programs that use it. Choose the file itself and not a shortcut. If it is in a cloud folder such as OneDrive, download it first.","could not be read"]
};
function discLine({disc}) {
  const known=Object.hasOwn(discTexts,disc.state) ? disc.state : "unread";
  const [state,text,copy]=discTexts[known];
  const file=disc.name && known!=="none" ? [(state==="ready" ? "The original game. Use this file in Rio: " : "File: ")+disc.name] : [];
  return line("disc","Your game disc",state,state==="ready" ? file : [...file,text],copy,
    known==="unchecked" ? [] : [["disc",known==="none" ? "Choose your disc…" : "Choose another disc…"]]);
}

function rosterLines(league,inside,opponent) {
  const own=clubName(league,league.clubId,"your club");
  const old=league.stale ? ["The league's website did not answer, so this compares with the copy from last time."] : [];
  const current=name=>"Rio has the current roster of "+name+(league.stale ? ", as of your last update." : ".");
  const title="Your roster in Rio", next="Go to “My next game” on this page. It puts the right file there.";
  if (!inside) return [line("roster",title,"todo","Choose Rio's folder first.","not checked, no folder")];
  const own_={
    same:["ready",current(own),"current"],
    different:["todo","Rio has a different roster of "+own+". "+next,"different from the league's"],
    both:["todo","Rio has the current roster of "+own+" and another one that looks like it. In Rio, select Rosters and delete the one that differs from “My next game”.","current, but there is a second, different one"],
    missing:["todo","The roster of "+own+" is not in Rio yet. "+next,"not there"],
    unread:["unsure","Front Office could not read all files in Rio's Rosters folder. In Rio, select Rosters and compare your club with “My next game”.","could not be read"],
    incomplete:["unsure","The league's website has no complete lineup for "+own+" yet. Ask your organizer to finish it, then check again.","the website has no complete lineup for the club"]
  };
  const lines=[], [state,text,copy]=own_[inside.rosters[0]] ?? own_.unread;
  lines.push(line("roster",title,state,[text,...(state==="ready" ? [] : old)],copy));
  if (opponent) {
    const them=clubName(league,opponent,"Your next opponent"), skip=" For a game online you do not need it, because both players bring their own roster.";
    const [s,t,c]={
      same:["ready",current(them),"current"],
      different:["note","Rio has an older roster of "+them+"."+skip+" “My next game” can replace it.","different, not needed online"],
      both:["note","Rio has two different rosters of "+them+"."+skip,"two different ones, not needed online"],
      missing:["note","The roster of "+them+" is not in Rio."+skip,"not there, not needed online"]
    }[inside.rosters[1]] ?? ["note","Front Office could not compare the roster of "+them+"."+skip,"not compared, not needed online"];
    lines.push(line("opponent","Your next opponent's roster",s,t,c));
  }
  return lines;
}

// Read in Rio's code: with a Game Mode, Rio runs the mode's codes and none of the player's own (Gecko::SetActiveCodes).
// The pictures of a League pack only fit characters that the texture code has marked, so without it the pack does nothing.
// Without a mode, both players get the host's codes. Then the worst case is a wrong uniform. Neither stops a Quick Match.
function leftoverLine({oldCode,oldPack}) {
  const title="Old league textures", tip="Without a Game Mode, this can show wrong uniforms.";
  if (typeof oldCode!=="boolean" || typeof oldPack!=="boolean") return line("old",title,"note",
    "Front Office could not read Rio's settings. If you used a league texture code or texture pack before, you can turn it off. "+tip,"Rio's settings could not be read");
  const on=[...(oldCode ? ["a texture code"] : []),...(oldPack ? ["a League texture pack"] : [])];
  if (!on.length) return line("old",title,"ready","None is turned on.","nothing turned on");
  return line("old",title,"note",[
    "From an earlier way to play league games, "+list(on)+(on.length>1 ? " are" : " is")+" still turned on in Rio. That does not stop a league game. "+tip,
    "To turn "+(on.length>1 ? "them" : "it")+" off in Rio: "+[...(oldCode ? ["select Mods in the toolbar for the code"] : []),
      ...(oldPack ? ["select Textures in the toolbar for the packs whose names start with “League”"] : [])].join(", and ")+"."],
    list(on)+" still turned on");
}

function modeLine(league) {
  const mode=plain(plain(league.manifest).rio).tag_set_id, known=Number.isInteger(mode) && mode>0 && mode<2**31;
  return line("mode","Game Mode","look",[
    known ? "Your league plays with Game Mode "+mode+". Whoever hosts the lobby chooses it there. Front Office cannot see that." :
      "Your league's website does not name the Game Mode. If you host the lobby, ask your organizer which one to choose.",
    "It needs the tag “Quick Match Allowed”. If Rio says that the mode does not allow Quick Match, tell your organizer."],
    known ? "ID "+mode+", chosen in the lobby" : "not named by the league");
}

/** One entry for each line of the checklist. seen is the answer of check_setup. */
export function setupLines(league,seen,{opponent}=leagueRosters(league)) {
  const inside=seen.inside, version=versionLine(league,inside), rosters=rosterLines(league,inside,opponent);
  const unread=inside?.onlyInCloud && (inside.lastGame.state==="unread" ? version : inside.rosters[0]==="unread" ? rosters[0] : null);
  if (unread) {
    unread.text.push("Some of Rio's files are only in the cloud (OneDrive). In File Explorer, right-click Rio's folder and choose “Always keep on this device”.");
    unread.copy+="; some of Rio's files are only in the cloud";
  }
  return [folderLine(seen),version,discLine(seen),...rosters,
    ...(inside ? [leftoverLine(inside)] : []),modeLine(league)];
}

export function summary(lines) {
  const of=state=>lines.filter(l=>l.state===state).map(l=>l.title.replace(/^(Your|Old)/,w=>w.toLowerCase()));
  const todo=of("todo"), unsure=of("unsure"), look=of("look");
  const also=look.length ? "Only you can check this: "+list(look)+"." : "";
  if (todo.length) return [todo.length===1 ? "One thing to do before you play" : todo.length+" things to do before you play","Next: "+list(todo)+"."];
  if (unsure.length) return ["Almost ready","Front Office can't tell about "+list(unsure)+". The list says what to do. "+also];
  return ["You're ready to play",also];
}

const words={ready:"Ready",todo:"To do",unsure:"Can't tell",look:"Check yourself",note:"Good to know"};

/** For a chat with the organizer. Only fixed texts, version numbers and the mode's ID. */
export const organizerText=lines=>["Front Office, setup check: "+summary(lines)[0],
  ...lines.map(l=>"- "+l.title+": "+words[l.state]+" ("+l.copy+")")].join("\n");

export function setupCheck(ctx,league) {
  const {tag,group,button,invoke,message}=ctx;
  // Only the top line is open when everything is ready.
  const node=group("sd-detail sc-check"), fold=tag("details"), top=tag("summary"), head=group("sc-head"), rows=group("sd-detail"), copied=group("sd-detail");
  head.setAttribute("role","status");
  let lines=[], drawn="", running=false, again=false, reading=false, shown=false, wasReady=null;

  async function choose(command,args) {
    if (!await invoke(command,args)) return;
    message("");
    await check();
    // For other parts of this page that use the folder
    if (command!=="choose_setup_disc") window.dispatchEvent(new Event("rio-folder-changed"));
  }
  const actions={folder:()=>choose("choose_rio_folder"),disc:()=>choose("choose_setup_disc"),
    place:path=>choose("use_usual_rio_folder",{path})};

  function draw(next) {
    const text=JSON.stringify(next);
    // Keep the keyboard focus if nothing is new.
    if (text===drawn) return;
    drawn=text;
    lines=next;
    copied.replaceChildren();
    // The player can open and close it. It only moves by itself when the answer changes.
    const ready=!lines.some(l=>["todo","unsure"].includes(l.state));
    if (ready!==wasReady) fold.open=!ready;
    wasReady=ready;
    const [title,more]=summary(lines);
    head.replaceChildren(tag("h3",title),...(more ? [tag("p",more)] : []));
    rows.replaceChildren(...lines.map(l=>{
      const done=l.state==="ready", content=group("lm-cardtext",tag("strong",l.title),...l.text.map(t=>tag("p",t)));
      // One row may cut a long path or name.
      if (done) content.lastChild.title=l.text[0];
      for (const [what,label,path] of l.actions) {
        const press=button(done ? "Change…" : label,()=>actions[what](path));
        if (done) press.setAttribute("aria-label",label);
        content.append(done ? press : group("lm-actions",...(path ? [tag("code",path)] : []),press));
      }
      const row=group("lm-game sc-row"+(done ? " sc-done" : ""),tag("b",words[l.state],"sc-state sc-"+l.state),content);
      row.dataset.check=l.id;
      return row;
    }),tag("small","Uniforms: Rio does not show league uniforms yet. You do not need to install any."));
  }

  // Reading the disc takes some seconds. The rest of the window stays usable.
  async function readDisc() {
    if (reading) return;
    reading=true;
    try {
      await invoke("check_setup_disc");
      // Still reading here, so a file that keeps changing is not read again and again.
      await check();
    }
    catch (e) { message(e?.message || String(e),true); }
    finally { reading=false; }
  }

  async function check() {
    again=running;
    if (running) return;
    running=true;
    try {
      do {
        again=false;
        const game=ctx.gameRosters?.() ?? leagueRosters(league);
        const seen=await invoke("check_setup",{rosters:game.files});
        draw(setupLines(league,seen,game));
        if (seen.disc.state==="unchecked") void readDisc();
      } while (again);
    } catch {
      drawn="";
      wasReady=null;
      fold.open=true;
      head.replaceChildren(tag("h3","Front Office could not check this computer"),tag("p","Select Check again. If that does not help, restart Front Office."));
    } finally { running=false; }
  }

  async function copy() {
    const text=organizerText(lines);
    try {
      await navigator.clipboard.writeText(text);
      copied.replaceChildren(tag("p","Copied. Paste it into a message to your organizer."));
    } catch {
      const box=tag("textarea");
      box.readOnly=true;
      box.rows=lines.length+1;
      box.setAttribute("aria-label","Text for the organizer");
      box.value=text;
      copied.replaceChildren(tag("p","Copy this text:"),box);
      box.focus();
      box.select();
    }
  }

  // The player fixes things in Rio and comes back to this window.
  const events=["focus","rio-rosters-changed"];
  const back=()=>{
    if (node.isConnected) { void check(); }
    else if (shown) for (const e of events) window.removeEventListener(e,back);
  };
  for (const e of events) window.addEventListener(e,back);

  head.append(tag("h3","Checking your computer…"));
  top.append(head);
  fold.append(top,group("sd-detail sc-list",rows,group("lm-actions",button("Check again",check),
    button("Copy for the organizer",()=>{ if (lines.length) return copy(); })),copied));
  node.append(fold);
  void check().then(()=>{ shown=true; });
  return node;
}
