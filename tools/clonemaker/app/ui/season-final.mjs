export function finalScore({button,invoke,message},lineup,result) {
  const team=side=>({code:lineup[side].abbreviation,name:lineup[side].displayName,runs:result[side]});
  const card={away:team("away"),home:team("home"),practice:lineup.rehearsal};
  return button("Save OBS final…",async()=>{
    const path=await invoke("save_league_final",{card});
    if (path) message("Saved "+path+". Hide the live board and player labels. Refresh the final source in OBS at 880 × 130.");
  });
}
