// "My next game" in the real window with a made-up league. Rio and the disk are mocked: the Rust tests check the files.
import {fixture} from "../selftest/proof-fixture.mjs";
import {clubs,joined} from "../selftest/joined-fixture.mjs";
import {addSeries} from "../ui/season-series.mjs";
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL("..",import.meta.url)));
const base=path.resolve("ui"),shots=process.env.NEXT_GAME_SHOTS;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath(),headless:true});
const pg=await browser.newPage({viewport:{width:1320,height:780}});
pg.setDefaultTimeout(4000);
const errors=[];
pg.on("pageerror",e=>errors.push(e.message));
pg.on("dialog",d=>{errors.push("dialog");d.dismiss();});
await pg.route("**/*",async r=>{
  const url=new URL(r.request().url()),p=path.resolve(base,url.pathname.slice(1) || "index.html");
  if (url.origin!=="https://test.local" || !p.startsWith(base+"/")) return r.abort();
  const body=await fs.readFile(p,"utf8").catch(()=>null);
  if (body===null) return r.fulfill({status:404});
  if (p.endsWith("index.html")) return r.fulfill({body:body.replace(/<script type="module" src="(app.js|rio-teams.mjs)"><\/script>/g,""),contentType:"text/html"});
  // The screens of the window get this object. The test mounts the panel with it.
  if (p.endsWith("league-manager.mjs")) return r.fulfill({body:body.replace("header.replaceChildren(","window.ctx=ctx;header.replaceChildren("),contentType:"text/javascript"});
  return r.fulfill({path:p,contentType:p.endsWith(".mjs") ? "text/javascript" : undefined});
});
await pg.addInitScript(()=>{
  window.calls=[];
  window.told=0;
  window.addEventListener("rio-rosters-changed",()=>{window.told++;});
  window.__TAURI__={core:{Channel:class {},invoke:async(op,arg)=>{
    if (op==="sources" || op==="stat_schema") return [];
    if (op==="choose_rio_folder") {window.folder="/rio";return window.folder;}
    if (op==="put_rio_rosters") {
      window.calls.push(arg);
      if (!window.folder) return null;
      if (window.inRio && !arg.agreed.includes("yes")) return {folder:"/rio/Rosters",written:[],questions:[
        {id:arg.rosters[0].ID,name:arg.rosters[0].Name,file:"x.json",kind:window.kind,inRio:window.inRio,answer:"yes"}]};
      return {folder:"/rio/Rosters",questions:[],written:arg.rosters.map((r,i)=>({name:r.Name,file:r.Name+".json",
        state:i || !window.inRio ? "new" : "updated",copy:i || !window.inRio ? null : "Replaced by Front Office/"+r.Name+" 2027-01-01 20-15-00.json"}))};
    }
    return null;
  }}};
});
const desk=pg.locator(".league-manager"),panel=desk.locator("#panel");
const click=async(name,box=desk)=>{
  await box.getByRole("button",{name,exact:true}).first().click();
  await pg.locator(".league-manager[aria-busy]").waitFor({state:"detached"});
};
// What the setup check sees, and how often it was told to look again.
const check=league=>pg.evaluate(async league=>{
  const {gameRosters}=await import("/next-game.mjs"),told=window.told;
  window.told=0;
  return {...gameRosters(league),told};
},league);
const mount=league=>pg.evaluate(async league=>{
  const {nextGame}=await import("/next-game.mjs");
  // The screen of a player has neither of these.
  const {files,feedStatus,showFeed,...ctx}=window.ctx;
  const node=nextGame(ctx,league);
  node.id="panel";
  window.ctx.form.replaceChildren();
  window.ctx.message();
  window.ctx.page.replaceChildren(node);
},league);
const shot=async name=>{
  if (!shots) return;
  await pg.screenshot({path:path.join(shots,name+".png")});
};
// The rest of a long screen, one window height at a time.
const whole=async name=>{
  if (!shots) return;
  const box=desk.locator(".lm-panel");
  for (let i=1;await box.evaluate((n,i)=>{n.scrollTop=i*(n.clientHeight-40);return n.scrollTop>(i-1)*(n.clientHeight-40)+1;},i);i++)
    await shot(name+"-down"+i);
  await box.evaluate(n=>{n.scrollTop=0;});
};
const text=()=>panel.innerText();
try {
  await pg.goto("https://test.local");
  await pg.locator("[data-open-league]").click();
  await desk.waitFor();

  let book=clubs();
  const [iro,ccc,smh]=book.teams.map(t=>t.league.teamId);
  book=addSeries(addSeries(book,iro,ccc,{week:1}),smh,iro,{week:2});
  const league=joined(book,iro,{scores:{0:[4,2]}});
  await mount(league);
  assert.match(await text(),/Your next game[\s\S]*Week 1 · Game 2 of 3[\s\S]*at Copper Canyon Comets/);
  assert.match(await text(),/These are not the confirmed lineups yet/);
  assert.match(await text(),/Superstars will still change[\s\S]*Ironwood Owls: 1 in this game, 0 on the website/);
  assert.equal(await panel.locator("tbody tr").count(),18);
  await shot("1-website-lineup");
  await whole("1-website-lineup");

  // The first time, there is no folder. After the choice, the same rosters are written.
  await click("Put rosters in Rio");
  assert.match(await text(),/In Rio's Rosters folder[\s\S]*Ironwood Owls: new[\s\S]*select Refresh/);
  const [first,second]=await pg.evaluate(()=>window.calls);
  assert.deepEqual(first,second);
  assert.deepEqual(first.rosters.map(r=>r.Name),["Ironwood Owls","Copper Canyon Comets"]);
  // Once for the new folder, once for the files.
  assert.deepEqual(await check(league),{opponent:ccc,files:first.rosters,told:2});
  await pg.evaluate(()=>window.dispatchEvent(new Event("rio-folder-changed")));
  assert.doesNotMatch(await text(),/In Rio's Rosters folder/);
  await click("Put rosters in Rio");

  // The refreshed website has another lineup: what is in Rio is old.
  const newer=structuredClone(league);
  newer.rosters[iro].Players.reverse();
  await mount(newer);
  assert.match(await text(),/The lineups are not the ones you put in Rio/);

  // The player changed one roster in Rio.
  await pg.evaluate(r=>{
    const mine=structuredClone(r);
    mine.Players[0].Superstar=1;
    [mine.Players[1]["Fielding Position"],mine.Players[2]["Fielding Position"]]=[2,1];
    window.inRio=mine;
    window.kind="changed";
  },first.rosters[0]);
  await mount(league);
  await click("Put rosters in Rio");
  assert.match(await desk.locator(".lm-form").innerText(),/Replace this roster in Rio\?[\s\S]*Maybe you changed it in Rio[\s\S]*keeps a copy/);
  assert.equal(await desk.locator(".lm-form tbody tr").count(),3);
  await shot("2-changed-in-rio");
  await click("Cancel");
  assert.equal(await pg.evaluate(()=>window.calls.at(-1).agreed.length),0);
  await pg.evaluate(()=>{window.kind="other";});
  await click("Put rosters in Rio");
  assert.match(await desk.locator(".lm-form").innerText(),/another roster with this name/);
  await click("Replace");
  assert.match(await text(),/Ironwood Owls: replaced[\s\S]*kept as Replaced by Front Office/);
  await panel.getByText("In Rio's Rosters folder").scrollIntoViewIfNeeded();
  await shot("2-written");
  await pg.evaluate(()=>{window.inRio=null;});

  // Another game first.
  await click("Show this game",panel);
  assert.match(await text(),/The game you chose[\s\S]*Game 3 of 3[\s\S]*Game 2 of this series has no result/);
  await pg.evaluate(()=>{window.told=0;});
  await click("Back to that game");
  assert.equal((await check(league)).told,1);
  assert.match(await text(),/^Your next game/);

  // A matchup file from the organizer, while the website already has another lineup.
  const f=fixture({rosters:true,sameHands:true});
  const mine=f.matchup.lineup.away.teamId;
  const pines=joined(f.book,mine);
  const moved=pines.rosters[mine].Players;
  moved.splice(1,0,moved.shift());
  const give=(doc,name="Matchup.json")=>panel.locator(".lm-file input").setInputFiles({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(doc))});
  await mount(pines);
  assert.match(await text(),/Check the order of these copies/);
  await give({...f.matchup,lineup:{...f.matchup.lineup,stadium:"Yoshi Park"}});
  await desk.locator(".lm-error").waitFor();
  assert.match(await text(),/not the confirmed lineups yet/);
  await mount(league);
  await give(f.matchup);
  await desk.getByText(/This matchup file is from another league/).waitFor();
  await give("just text");
  await give({format:"mssb-league-season-v2"});
  await desk.getByText(/This file is a season backup/).waitFor();
  await mount(pines);
  await give(f.matchup);
  await panel.getByText("These are the confirmed lineups for this game").waitFor();
  const seen=await check(pines);
  assert.deepEqual([seen.told,...seen.files.map(r=>r.Logo)],[1,32,0]);
  assert.equal(seen.files[0].Players[0]["Player ID"],f.matchup.lineup.away.players[0].playerId);
  assert.match(await text(),/The matchup file counts/);
  assert.match(await text(),/PIN batter 1[\s\S]*PIN batter 2/);
  assert.match(await text(),/Summit gets port 1[\s\S]*After the game[\s\S]*Capture opening…/);
  await shot("3-matchup-file");
  await whole("3-matchup-file");
  await click("Put rosters in Rio");
  const call=await pg.evaluate(()=>window.calls.at(-1));
  assert.deepEqual(call.rosters.map(r=>r.Logo),[32,0]);
  assert.equal(call.rosters[0].Players[0]["Player ID"],f.matchup.lineup.away.players[0].playerId);
  // It is still there after the league was refreshed, and gone when the website has the result.
  await mount(pines);
  assert.match(await text(),/These are the confirmed lineups/);
  await mount(joined(f.book,mine,{scores:{0:[3,1]}}));
  assert.match(await text(),/Game 2 of 3[\s\S]*not the confirmed lineups/);

  // Names from a website are text and never page content.
  const evil=structuredClone(league);
  for (const c of evil.season.clubs) c.name="<img src=x onerror=alert(1)> ‮slwO";
  for (const r of Object.values(evil.rosters)) for (const p of r.Players) p["Player Name"]="<script>alert(1)</script>"+"W".repeat(300);
  await mount(evil);
  assert.match(await text(),/<img src=x onerror=alert\(1\)>/);
  assert.equal(await panel.locator("img,script").count(),0);
  assert.ok(await pg.evaluate(()=>document.querySelector(".lm-panel").scrollWidth<=document.querySelector(".lm-panel").clientWidth+1));

  await mount(joined(book,iro,{scores:Object.fromEntries([0,1,2,3,4,5].map(i=>[i,[i,9]]))}));
  assert.match(await text(),/All games of Ironwood Owls are played\. Your record: /);
  await shot("4-season-over");
  const empty=clubs();
  await mount(joined(empty,empty.teams[0].league.teamId));
  assert.match(await text(),/no schedule yet/);
  await pg.setViewportSize({width:900,height:700});
  await mount(league);
  await shot("5-narrow");
  assert.deepEqual(errors,[]);
  console.log("My next game: website and matchup lineups, rosters, questions, order, hostile names and empty seasons are fine.");
} finally {
  await browser.close();
}
