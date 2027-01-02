import {captainSlots} from "./rio-roster.mjs";

export const stockHands = Object.freeze(["Right", "Left"]);
export const stockCharacters = Object.freeze([
  "Mario","Luigi","DK","Diddy","Peach","Daisy","Yoshi","Baby Mario","Baby Luigi",
  "Bowser","Wario","Waluigi","Koopa(G)","Toad(R)","Boo","Toadette","Shy Guy(R)","Birdo","Monty",
  "Bowser Jr","Paratroopa(R)","Pianta(B)","Pianta(R)","Pianta(Y)","Noki(B)","Noki(R)","Noki(G)",
  "Bro(H)","Toadsworth","Toad(B)","Toad(Y)","Toad(G)","Toad(P)","Magikoopa(B)","Magikoopa(R)",
  "Magikoopa(G)","Magikoopa(Y)","King Boo","Petey","Dixie","Goomba","Paragoomba","Koopa(R)",
  "Paratroopa(G)","Shy Guy(B)","Shy Guy(Y)","Shy Guy(G)","Shy Guy(Bk)","Dry Bones(Gy)",
  "Dry Bones(G)","Dry Bones(R)","Dry Bones(B)","Bro(F)","Bro(B)"
]);

export const stockStadiums = Object.freeze([
  "Mario Stadium","Bowser Castle","Wario Palace","Yoshi Park","Peach Garden","DK Jungle"
]);

// Without a start method the game starts from a Fast Reset file. "rosters" is Rio's Quick Match: a new game from two roster files.
export const newGameMethods = Object.freeze(["menu","rosters"]);
// Quick Match came with Rio 2.3.2. Before that, a private test build did the same and called itself 2.3.0.
export const quickMatchVersion = "2.3.2";
export const versionFits = lineup => lineup.version === "2.3.0" ||
  (lineup.startMethod === "rosters" && lineup.version === quickMatchVersion);

const integer = (n,max) => Number.isInteger(n) && n >= 0 && n <= max;
const text = s => typeof s === "string" && s.length > 0 && s.trim() === s && !/\p{Cc}/u.test(s);
function check(ok, message) {
  if (!ok) throw Error(message);
}

function validateSide(label, side, playerIds, rehearsal, method) {
  const {player,port,players,logo} = side;
  check(text(player) && new TextEncoder().encode(player).length<=30 &&
    !/^[+]|[\s_"\\-]/u.test(player) && integer(port,5) &&
    (port < 4 ? player !== "CPU" : rehearsal && player === "CPU"),
    "Check the " + label + " controller port and exact Rio name. Use at most 30 UTF-8 bytes, no spaces, underscores, hyphens, quotes or backslashes, and no leading plus.");
  check(integer(logo,47), "Choose a " + label + " logo.");
  check(Array.isArray(players) && players.length === 9 &&
    players.filter(p => p?.captain).length === 1 &&
    new Set(players.map(p => p?.fieldingPosition)).size === 9,
    "Choose nine " + label + " batters, one captain and nine different field positions.");
  for (const [i,p] of players.entries()) {
    const key = label+" Roster "+i;
    check(text(p?.playerId) && !playerIds.has(p.playerId) &&
      integer(p.sourceCharId,53) && stockCharacters[p.sourceCharId] === p.character &&
      integer(p.fieldingPosition,8) && typeof p.captain === "boolean" && typeof p.superstar === "boolean" &&
      stockHands.includes(p.battingHand) && stockHands.includes(p.fieldingHand), "Check " + key + ".");
    playerIds.add(p.playerId);
    if (method) {
      check(!p.captain || captainSlots.has(p.sourceCharId),"Choose a valid captain.");
      check(!p.superstar || p.fieldingPosition!==0,"A Superstar cannot pitch.");
      check(method!=="menu" || !p.captain || !players.slice(i+1).some(q=>q?.sourceCharId===p.sourceCharId),
        "In normal menus, choose the last copy of the "+label+" captain in batting order.");
    }
  }
  check(!method || port!==4,"Use port 5 for the CPU in a new game.");
}

function addSide(hud,label,{player,port,players,logo}) {
  hud[label+" Player"] = player;
  hud[label+" Port"] = port;
  hud[label+" Logo"] = logo;
  hud[label+" Score"] = 0;
  hud[label+" Hits"] = 0;
  hud[label+" Inning Scores"] = [0];
  hud[label+" Stars"] = 0;
  hud[label+" Batter Roster Loc"] = 0;
  for (const [i,p] of players.entries()) {
    const key = label+" Roster "+i;
    // Rio serializes Team as the side even when controller 1 plays Home.
    hud[key] = {Team:label === "Away" ? "0" : "1",RosterID:i,CharID:p.sourceCharId,
      Superstar:Number(p.superstar),Captain:Number(p.captain),
      "Fielding Hand":stockHands.indexOf(p.fieldingHand),"Batting Hand":stockHands.indexOf(p.battingHand),
      "Fielding Position":p.fieldingPosition,"Defensive Stats":{Stamina:10}};
  }
}

function requireFile(lineup) {
  check(lineup && !Object.hasOwn(lineup,"startMethod"),"Games from the normal menus or from rosters do not use a Fast Reset starting HUD.");
}

export function ensureBootSupported(lineup) {
  requireFile(lineup);
  for (const side of [lineup.away,lineup.home]) {
    check(side.players.every(p=>p.superstar===false),
      "Rio 2.3.0 Fast Reset records the Superstar request but leaves the Star table and bonuses unchanged. Keep the planned lineup and stop this export.");
  }
  return lineup;
}

export function validateLineup(lineup) {
  check(lineup && (!Object.hasOwn(lineup,"startMethod") || newGameMethods.includes(lineup.startMethod)),"Check the start method.");
  check(lineup?.format === "mssb-stock-lineup-v1" && lineup.confirmed === true &&
    versionFits(lineup) && text(lineup.bookId) && text(lineup.gameId) &&
    typeof lineup.startGameId === "string" && /^[1-9a-f][0-9a-f]{0,12}$/.test(lineup.startGameId),
    "Use a confirmed lineup for a supported Rio version with a starting game ID.");
  const {away,home,tagSetId,rehearsal,starSkills,mercy} = lineup;
  check(text(away?.teamId) && text(home?.teamId) && away.teamId !== home.teamId &&
    away.player !== home.player && (away.port === 0) !== (home.port === 0),
    "Choose two different clubs and lobby names. Assign port 0 to Player 1.");
  check(typeof rehearsal === "boolean" && (rehearsal ? tagSetId === -1 :
    integer(tagSetId,2147483647) && tagSetId > 0), "Check the game mode ID.");
  const stadium = stockStadiums.indexOf(lineup.stadium);
  check(stadium >= 0 && typeof starSkills === "boolean" && typeof mercy === "boolean",
    "Choose a stadium and set Star Skills and Mercy.");
  const ids = new Set();
  validateSide("Away",away,ids,rehearsal,lineup.startMethod);
  validateSide("Home",home,ids,rehearsal,lineup.startMethod);
  return lineup;
}

export function startingHud(lineup) {
  requireFile(lineup);
  const {away,home,tagSetId,starSkills,mercy} = validateLineup(lineup);
  const stadium = stockStadiums.indexOf(lineup.stadium);
  const hud = {Version:lineup.version,GameID:lineup.startGameId,TagSetID:tagSetId,
    "Loaded from HUD":0,StadiumID:stadium,"Innings Selected":9,"First Batting Team":away.port === 0 ? 0 : 1,
    "Star Skills On":Number(starSkills),"Mercy On":Number(mercy),"Event Num":"0a",
    Inning:1,"Half Inning":0,Balls:0,Strikes:0,Outs:0,"Star Chance":0,"Pitcher Stamina":10,
    "Chemistry Links on Base":0,"Num Outs During Play":0,"Batter Roster Loc":0};
  addSide(hud,"Away",away);
  addSide(hud,"Home",home);
  hud["Pitcher Roster Loc"] = home.players.findIndex(p => p.fieldingPosition === 0);
  return hud;
}

function matches(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && matches(a[k],b[k]));
}

export function validateStartingHud(lineup,hud) {
  check(matches(startingHud(lineup),hud), "The starting HUD differs from the confirmed lineup.");
  return hud;
}
