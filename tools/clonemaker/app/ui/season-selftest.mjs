import {openSeasons} from "./league-store.mjs";
import {startingHud} from "./stock-hud.mjs";
import {currentLineup} from "./season-match.mjs";

export async function seasonSelftest({manager,leagueButton,check,waitFor,choose}) {
  const find=selector=>manager().querySelector(selector);
  const click=async name=>{
    const control=leagueButton(name);
    if (!control || control.disabled) throw Error("Missing Front Office action "+name);
    control.click();
    await waitFor(()=>!manager().hasAttribute("aria-busy"),"Front Office · "+name);
    const problem=find(".lm-note.lm-error");
    if (problem) throw Error(problem.textContent);
  };
  await click("Try an exhibition");
  const first=".sd-entry tbody tr:first-child";
  const label=()=>find(first+" .lm-player");
  const selection=name=>find('select[aria-label="'+name+' for #24 · Cedar"]');
  const pick=async(name,value)=>{
    choose(selection(name),value);
    await waitFor(()=>!manager().hasAttribute("aria-busy"),name+" saved");
  };
  const key=find(".sd-entry tbody tr:nth-child(3) .lm-player").title;
  await pick("Batting order",0);
  await pick("Position",6);
  check(label().title===key && label().textContent.includes("Cedar") &&
    selection("Position").value==="6","Front Office keeps the duplicate player ID through batting and field changes");
  await click("Schedule");
  await click("Set up game");
  await click("Review both teams");
  check(manager().querySelectorAll(".sd-pair tbody tr").length===18,"preview both nine-player lineups");
  await click("Confirm lineup");
  const saved=await openSeasons();
  try {
    const {book}=await saved.get(find(".lm-rail select").value);
    const l=currentLineup(book,book.games[0]);
    const hud=startingHud(l);
    check(l.away.players[0].playerId===key && hud["Away Roster 0"].CharID===2 &&
      hud["Away Roster 0"]["Fielding Position"]===6 && hud["Away Roster 0"]["Fielding Hand"]===1 &&
      hud["Innings Selected"]===9 && hud.TagSetID===-1,"verified saved duplicate identity and native 9-inning starting HUD");
  } finally {saved.close();}
  // A game from two Rio rosters needs neither a pack nor the original disc.
  await click("Change lineup");
  choose([...manager().querySelectorAll("label")].find(l=>l.textContent.startsWith("Start game")).querySelector("select"),"rosters");
  await click("Review both teams");
  await click("Confirm lineup");
  check(Boolean(leagueButton("Save matchup…")) && !leagueButton("Build pack…"),"a game from Rio rosters saves a matchup without a pack");
  await click("Artwork");
  await waitFor(()=>leagueButton("Add PNGs…"),"artwork library");
  await click("Trades");
  check(Boolean(leagueButton("Review proposal")),"multi-club trade editor");
  await click("Standings");
  check(manager().querySelectorAll(".lm-page tbody tr").length===2,"two unplayed exhibition clubs in the standings");
}
