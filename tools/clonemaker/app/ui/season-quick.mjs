// Rio's Quick Match (2.3.2): the roster files of one confirmed game, and the steps for the people who play it.
// The names of windows, buttons and messages are the ones in Rio's source.
import {stockHands} from "./stock-hud.mjs";
import {sameCopies} from "./stock-results.mjs";

const sides=["away","home"];
const nameOf=p=>(p.number ? "#"+p.number+" " : "")+p.displayName;
const list=names=>names.length<3 ? names.join(" and ") : names.slice(0,-1).join(", ")+" and "+names.at(-1);
// Rio's setup writes the parks differently from its result files.
const parks={"Peach Garden":"Peach's Garden","Wario Palace":"Wario's Palace","Yoshi Park":"Yoshi's Park",
  "DK Jungle":"DK's Jungle","Bowser Castle":"Bowser's Castle"};
const onOff=value=>value ? "on" : "off";

/** One club exactly as confirmed for this game, with its logo. Rio keeps the three keys with the identity and does not use them. */
export function gameRoster(lineup,side) {
  const t=lineup[side];
  return {"Roster Format":1,ID:t.teamId.replaceAll("-","").toLowerCase(),Name:t.displayName,Logo:t.logo,
    Players:t.players.map(p=>({CharID:p.sourceCharId,"Fielding Position":p.fieldingPosition,
      "Batting Hand":stockHands.indexOf(p.battingHand),"Fielding Hand":stockHands.indexOf(p.fieldingHand),
      Superstar:Number(p.superstar),Captain:Number(p.captain),
      "Player ID":p.playerId,"Player Name":p.displayName,...(p.number ? {"Jersey Number":p.number} : {})}))};
}

/** One sentence for each group of copies that could change places without a trace. */
export const copyWarnings=lineup=>sameCopies(lineup).map(({side,players})=>
  lineup[side].displayName+": "+list(players.map(nameOf))+" are "+(players.length===2 ? "both " : "all ")+players[0].character+" with the same hands.");

const gap="Rio does not write down which copy is which. If two of them trade both their batting spot and their position, nobody can see it afterwards, and the stats go to the wrong player.";

export function quickSteps(lineup) {
  const {away,home,rehearsal}=lineup;
  const cpu=sides.some(s=>lineup[s].player==="CPU");
  const [first,second]=away.port===0 ? [away,home] : [home,away];
  const settings="Home team: "+(cpu ? "Player "+(home===first ? 1 : 2) : home.player)+" · Stadium: "+(parks[lineup.stadium] ?? lineup.stadium)+
    " · Innings: 9 · Star skills: "+onOff(lineup.starSkills)+" · Mercy: "+onOff(lineup.mercy);
  const roster=["In Rio, select Rosters in the toolbar. Then select Open Rosters Folder. This is where the file has to go.",
    cpu ? "Here, select both Save buttons below. Put both files in that folder." :
      "Here, select the Save button of your own club. Put the file in that folder. You do not need the other club.",
    "If a file with this name is already there, replace it. Do not keep an older copy.",
    "In Rio's Rosters window, select Refresh. The club must be in the list without “(incomplete)”."];
  const watch=["In Front Office, select Capture opening… → Watch first pitch…. Choose Rio's user folder. In Rio, File → Open User Folder shows where it is.",
    "Wait for “Rio folder found and lineup checked”. It stays ready for 15 minutes."];
  const finish="After the last out, select Save result for organizer… and send that file to the organizer.";
  if (cpu) return [
    ["1. Put both rosters in Rio",roster],
    ["2. Get Front Office ready",watch],
    ["3. Start the game",["In Rio's settings, choose no Game Mode. Player 1 must be "+first.player+".",
      "In the Rosters window, select Test Game….","Players: Player 1 vs. CPU · "+settings,
      "Player 1: "+first.displayName+" · Player 2: "+second.displayName+". Do not change the lineups.",
      "Compare both lineups with the list above. Then select Start Game and play the first pitch.",finish]]];
  return [
    ["1. Put your roster in Rio · both players",roster],
    ["2. Set up the lobby · host",[
      rehearsal ? "Choose no Game Mode." :
        "Choose the league's Game Mode, ID "+lineup.tagSetId+". It needs the tag “Quick Match Allowed”.",
      "Select Assign Controller Ports. "+first.player+" gets port 1. "+second.player+" gets port "+(second.port+1)+". Nobody else gets a port.",
      "Turn on Quick Match Set-up.",settings,
      "If you used a League texture pack or texture code before, turn it off."]],
    ["3. Choose your roster · both players",[
      "Choose your club in the list next to your name. "+first.player+" plays "+first.displayName+", "+second.player+" plays "+second.displayName+".",
      "Compare both lineups with the list above: order, position, batting hand (B), throwing hand (T) and Superstars (★).",
      "Do not change the lineup here. If you did, select Reset.",
      "Select Ready. If anybody changes something after that, both of you have to check and select Ready again."]],
    ["4. Play · both players",[...watch,
      "When both of you are ready, the host selects Start. Play the first pitch.",
      "Compare the Rio game ID that Front Office shows. It must be the same for both of you.",finish]]];
}

/** What Rio says, and what to do about it. The quotes are Rio's own texts. */
export const quickProblems=Object.freeze([
  ["“This Game Mode doesn't allow Quick Match.” Or the host cannot turn on Quick Match Set-up.",
    "You cannot fix this in the lobby. Tell the organizer: the league's Game Mode needs the tag “Quick Match Allowed”. Whoever manages the mode has to add it."],
  ["“This Game Mode needs a captain”, or the same message with “and …'s roster doesn't have one.”",
    "The roster has no captain. Rosters from Front Office always have one, so this is a different or changed file. Save your roster here again, replace the file, select Refresh and choose it again."],
  ["“No complete rosters”, or your club is missing from the list.",
    "The file is not in the Rosters folder, or Rio could not read it. Do part 1 again."],
  ["“… isn't ready for the Quick Match.”","That player has to check both lineups and select Ready."],
  ["Front Office says that a setting or a player differs.",
    "Stop the game. Correct what the message names. Then start again, with a new Capture opening…."]
].map(Object.freeze));

/** Shown to the organizer and to both players before the game. */
export function copyNotice({group,tag},lineup) {
  const copies=copyWarnings(lineup);
  return copies.length ? [group("sd-warn",tag("b","Check the order of these copies in the lobby"),...copies.map(text=>tag("p",text)),
    tag("p",gap+" Before you select Ready, compare the batting spot and position of each copy with this lineup."))] : [];
}

/** Shown after the first pitch and when the result comes in. matchedBy is stored with the result. */
export function matchNotice({group,tag},lineup,matchedBy) {
  if (matchedBy==="playerId") return [tag("p","Matched by player IDs. Rio's files name all 18 players.")];
  const copies=lineup.startMethod==="rosters" ? copyWarnings(lineup) : [];
  return [tag("p","Matched by batting order. Rio's files have no player IDs."),
    ...(copies.length ? [group("sd-warn",tag("b","Front Office cannot tell these copies apart"),...copies.map(text=>tag("p",text)),
      tag("p",gap+" Ask both players whether the order in the lobby was the confirmed one."))] : [])];
}

export function quickGuide(ctx,lineup) {
  const {group,tag,button,invoke,message}=ctx;
  const save=side=>button("Save "+lineup[side].displayName+" for Rio…",async()=>{
    const saved=await invoke("save_rio_club",{club:{roster:gameRoster(lineup,side),uniforms:{}}});
    if (saved) message("Saved "+saved.path+". In Rio's Rosters window, select Refresh.");
  });
  const steps=(title,items)=>{
    const ol=tag("ol");
    ol.append(...items.map(text=>tag("li",text)));
    return group("sd-detail",tag("strong",title),ol);
  };
  const help=tag("details");
  help.append(tag("summary","Something does not work"),...quickProblems.map(([says,fix])=>group("sd-info",tag("b",says),tag("p",fix))));
  const [roster,...rest]=quickSteps(lineup);
  return group("sd-detail",tag("h3","How to play this game with Quick Match"),
    tag("p","You need Project Rio 2.3.2. There is nothing to build here. Rio does not show uniforms yet, so all copies of a character look the same."),
    ...copyNotice(ctx,lineup),steps(...roster),group("lm-actions",...sides.map(save)),...rest.map(part=>steps(...part)),help);
}
