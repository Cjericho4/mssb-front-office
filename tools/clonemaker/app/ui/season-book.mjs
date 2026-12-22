function badge(team) {
  const node=document.createElement("canvas");
  node.width=node.height=256;
  node.style.width=node.style.height="54px";
  const ctx=node.getContext("2d");
  if (!ctx) throw Error("Cannot draw the club badge on this computer.");
  const {primaryColor,secondaryColor,abbreviation}=team.league;
  const rgb=primaryColor.slice(1).match(/../g).map(x=>parseInt(x,16));
  const ink=rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>150 ? "#091929" : "#fff";
  const disk=(radius,color)=>{
    ctx.beginPath();
    ctx.arc(128,128,radius,0,2*Math.PI);
    ctx.fillStyle=color;
    ctx.fill();
  };
  disk(124,"#fff");
  disk(120,primaryColor);
  disk(108,secondaryColor);
  disk(99,primaryColor);
  ctx.fillStyle=secondaryColor;
  ctx.beginPath();
  ctx.moveTo(110,176);
  ctx.lineTo(146,176);
  ctx.lineTo(146,193);
  ctx.lineTo(128,208);
  ctx.lineTo(110,193);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(92,68,72,7);
  ctx.fillStyle=ink;
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.font="900 76px Arial, sans-serif";
  ctx.fillText(abbreviation,128,129,176);
  node.setAttribute("aria-label",abbreviation+" badge");
  return node;
}

function rgba(node) {
  const bytes=node.getContext("2d").getImageData(0,0,256,256).data;
  let text="";
  for (let i=0;i<bytes.length;i+=8192) text+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(text);
}

export function bookExport(ctx) {
  const {button,book,prompt,input,field,tag,table,invoke,message,form}=ctx;
  return button("Stream Helper book…",()=>{
    const missing=book.teams.filter(t=>!t.player || t.player.toLowerCase()==="cpu");
    if (missing.length) throw Error("Enter a Rio username in Club details for "+missing.map(t=>t.league.abbreviation).join(", ")+".");
    const mode=input("",128),approved=tag("input");
    approved.type="checkbox";
    const entries=book.teams.map(t=>({rio:t.player,code:t.league.abbreviation,canvas:badge(t)}));
    prompt("Share club badges in Stream Helper",[
      tag("p","Book name · "+book.name),
      tag("p","Enter the exact mode name shown in Project Rio Stream Helper. This book gives each streamer a club badge and a name prefix. It contains no drafted player records."),
      field("Mode name in Stream Helper",mode),
      table(["Badge","Club","Rio username"],entries.map(t=>[t.canvas,t.code,t.rio])),
      tag("small","Review the usernames with each owner. The club code replaces the league sponsor prefix. If there is no main entry, the name or prefix can appear outside this mode. The oldest linked book takes priority."),
      field("I can share the book name, mode, usernames and club badges with both streamers.",approved)],
    "Save PRSH book…",async()=>{
      if (!mode.value.trim() || !approved.checked) throw Error("Enter the mode name and confirm sharing first.");
      const owners=entries.map(({canvas,code,rio})=>({code,rio,pixels:rgba(canvas)}));
      const path=await invoke("save_stream_book",{input:{name:book.name,mode:mode.value.trim(),owners}});
      if (path) {
        form.replaceChildren();
        message("Saved "+path+". Both streamers can use Address Book → Import book. Check the mode link on both computers.");
      }
    });
  });
}
