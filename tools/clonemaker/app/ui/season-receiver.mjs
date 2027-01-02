import {finalScore} from "./season-final.mjs";
import {cleanOpening,makeProof} from "./season-proof.mjs";
import {newId} from "./league.mjs";
import {matchNotice} from "./season-quick.mjs";

const key="league-desk.last-opening.v1";
const sides=["away","home"];
function saved() {
  const text=localStorage.getItem(key);
  if (!text) return null;
  try {return JSON.parse(text);} catch {return null;}
}

export function receiver(ctx,matchup,watchStart,obsSource) {
  const {group,tag,button,field,picker,prompt,form,message,invoke}=ctx;
  const {lineup,packSha256}=matchup;
  const reference=matchup.lineupSha256 || matchup.hudSha256;
  const panel=group("sd-detail");
  function refresh() {
    panel.replaceChildren(tag("h3","Stream and report"));
    const record=saved();
    if (record && record.packSha256===packSha256 && record.reference===reference) {
      const forget=button("Forget opening",()=>prompt("Forget this opening?",[
        tag("p","Keep it until you save the result. This clears the saved opening on this device. It leaves the Rio files unchanged.")],
      "Forget",()=>{
        if (saved()?.opening?.GameID!==record.opening?.GameID) throw Error("The saved opening changed. Reopen the matchup.");
        localStorage.removeItem(key);
        form.replaceChildren();
        refresh();
      }));
      try {
        const opening=cleanOpening(lineup,record.opening);
        panel.append(tag("p","Rio "+opening.GameID+" · Opening verified. Compare this ID with your opponent."),
          ...(lineup.startMethod==="rosters" ? matchNotice(ctx,lineup,opening["Away Roster 0"]["Player ID"] ? "playerId" : "battingOrder") : []),
          group("lm-actions",obsSource(ctx,lineup,opening.GameID),
            button("Save result for organizer…",()=>save(opening,record.capture),"lm-primary"),forget));
      } catch {
        panel.append(tag("p","This saved opening no longer matches. Check the original matchup before continuing."),forget);
      }
      return;
    }
    panel.append(tag("p",lineup.startMethod==="rosters" ? "Start watching before the first pitch. Do this before the host starts the game. If you stream, open Stream Helper first and save the OBS labels here after the first event." :
      "Open Stream Helper. Start watching before the first pitch. After the first event, save the OBS labels here."),
      button("Capture opening…",()=>prompt("Watch the opening",[
        tag("p",(packSha256 ? "Check the selected pack and both hashes" : "Check that both players have the same lineup hash and chose the rosters saved here")+". Front Office keeps one opening on this device with the roster and Rio names. It stays here until you replace or forget it."),
        ...(record ? [tag("b","This will replace the last opening. Save that result first.")] : [])],
      "Watch first pitch…",async()=>{
        const hud=await watchStart(ctx,lineup,matchup);
        if (!hud) return;
        const opening=cleanOpening(lineup,hud);
        localStorage.setItem(key,JSON.stringify({packSha256,reference,opening,capture:newId()}));
        refresh();
        message("Recorded opening for "+opening.GameID+". Save the local labels before broadcasting.");
        panel.scrollIntoView({block:"nearest"});
      }),"lm-primary"));
  }
  function save(opening,capture) {
    const human=sides.filter(s=>lineup[s].player!=="CPU");
    const options=human.map(s=>[s,lineup[s].player+" · "+lineup[s].displayName]);
    if (options.length>1) options.unshift(["","Select your side"]);
    const side=picker(options);
    prompt("Make a private result file",[
      field("Who streamed this game?",side),
      tag("p","Choose the Rio user folder after the game ends. This file includes both Rio names, roster checks, scores, player statistics and the play sequence. It excludes artwork and account credentials."),
      tag("small","Give the file privately to the organizer. The app sends nothing. Keep both final Rio files for disputes.")],
    "Choose Rio folder…",async()=>{
      if (!human.includes(side.value)) throw Error("Select your own side.");
      const final=await invoke("read_rio_game",{finished:true});
      if (!final) return;
      const proof=makeProof(matchup,side.value,opening,final,capture);
      const path=await invoke("save_league_result",{json:JSON.stringify(proof)});
      if (path) {
        const result={away:proof.report["Away Score"],home:proof.report["Home Score"]};
        form.replaceChildren(tag("h3","Final · "+lineup.away.abbreviation+" "+result.away+" – "+result.home+" "+lineup.home.abbreviation),
          tag("p","From your completed Rio report. Compare the score with your opponent. A walk-off can leave the live board showing the previous score. Hide the live board and player labels."),
          group("lm-actions",finalScore(ctx,lineup,result),button("Done",()=>form.replaceChildren())));
        message("Saved "+path+". Keep the original game reports until the organizer confirms the score.");
      }
    });
  }
  refresh();
  return panel;
}
