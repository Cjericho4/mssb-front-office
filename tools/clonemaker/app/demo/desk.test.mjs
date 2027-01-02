import {fixture} from "../selftest/proof-fixture.mjs";
import {makeProof} from "../ui/season-proof.mjs";
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {stockCharacters} from "../ui/stock-results.mjs";
import {stockLogos} from "../ui/stock-results.mjs";
import {positions} from "../ui/rio-roster.mjs";
import {fileURLToPath} from "node:url";
import {shareDesigns} from "../ui/season-share.mjs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
process.chdir(fileURLToPath(new URL("..",import.meta.url)));
const base=path.resolve("ui");
const chromiumPath=process.env.CHROME_PATH || chromium.executablePath();
const browser=await chromium.launch({executablePath:chromiumPath,headless:true});
const pg=await browser.newPage({viewport:{width:1320,height:780}});
pg.setDefaultTimeout(3500);
const errors=[];
pg.on("pageerror",e=>{errors.push(e);console.log(e.message);});
pg.on("console",e=>{if(e.type()==="error") console.error(e.text().slice(0,180));});
await pg.route("**/*",async r=>{
  const url=new URL(r.request().url());
  if(url.origin!=="https://test.local")return r.abort();
  const p=path.resolve(base,url.pathname.slice(1) || "index.html");
  if(!p.startsWith(base+"/")) return r.abort();
  const body=await fs.readFile(p).catch(()=>null);
  if(!body)return r.fulfill({status:404});
  if(p.endsWith("index.html"))return r.fulfill({body:body.toString().replace(/<script type="module" src="(app.js|rio-teams.mjs)"><\/script>/g,""),contentType:"text/html"});
  return r.fulfill({path:p,contentType:p.endsWith(".mjs") ? "text/javascript" : undefined});
});
const textureCode=await fs.readFile("src/tournament/stock/league-player-textures.txt","utf8");
await pg.addInitScript(({chars,logos,positions,textureCode})=>{
  Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value;}}});
  window.__TAURI__={core:{Channel:class {},invoke:async (op,arg)=>{
    if (op==="sources")return chars.map((name,id)=>({name,id}));
    if (op==="stat_schema")return [];
    if (op==="prepare_team_sheet")return arg.team;
    if (op==="save_season_backup") {window.backup=arg.json;return "ok";}
    if (op==="build_stock_matchup" || op==="install_stock_matchup") {
      if (op==="install_stock_matchup") window.installed=arg.input;
      window.built=arg.input;
      return {folder:"test",packName:"Test",files:268,hookSha256:"d".repeat(64),rehearsalCode:arg.input.lineup.rehearsal?textureCode:null,duplicateLooks:!!window.duplicate,packSha256:"b".repeat(64),
        ...(arg.input.lineup.startMethod==="menu" ? {lineupSha256:"c".repeat(64)} : {hudSha256:"a".repeat(64)}),warnings:[],coverage:Array.from({length:18},()=>({near:1,far:1,fallback_near:0,fallback_far:0}))};
    }
    if (op==="save_rio_club") {
      window.rioClub=arg.club;
      return {path:"/private/Summit Pines for Rio",uniforms:Object.keys(arg.club.uniforms).length,pictures:2};
    }
    if (op==="save_stream_book") {window.exportedBook=arg.input;return "Practice.prsh-book.zip";}
    if (op==="write_league_credit") {
      const created=!window.credit;
      window.credit=arg;
      return {folder:"/private/league-credit",path:"/private/league-credit/credit-"+arg.statement.gameId+".json",created};
    }
    if (op==="save_league_final") {window.finalCard=arg.card;return "Final.html";}
    if (op==="save_league_result") {window.proof=JSON.parse(arg.json);return "private.json";}
    if (op==="read_rio_game" && window.recorded) return window.recorded;
    if (op==="watch_rio_start") {
      if (window.recorded) return {hud:window.recorded.opening};
      arg.onReady.onmessage(true);
      if (window.hold) return new Promise(resolve=>{window.stop=resolve;});
      const l=arg.lineup,h=structuredClone(window.built.hud ?? window.menuOpening);
      h.GameID="cd123";
      h["Loaded from HUD"]=Number(l.startMethod!=="menu");
      h.StadiumID=l.stadium;
      for (const label of ["Away","Home"]) {
        const side=l[label.toLowerCase()];
        h[label+" Logo"]=logos[side.logo];
        for (const [i,p] of side.players.entries()) Object.assign(h[label+" Roster "+i],{
          CharID:p.character,Superstar:Number(p.superstar),Captain:Number(p.captain),"Fielding Hand":p.fieldingHand,"Batting Hand":p.battingHand,
          "Fielding Position":positions[p.fieldingPosition]});
      }
      return {hud:h};
    }
    if (op==="cancel_rio_watch") return window.stop(null);
    if (op==="start_league_feed") {window.obs=arg;return "http://127.0.0.1:18200/example/";}
    if (op==="stop_league_feed") {window.obs=null;return;}
    return null;
  }}};
},{chars:stockCharacters,logos:stockLogos,positions,textureCode});
const desk=pg.locator(".league-manager");
const btn=(name,container=desk)=>container.getByRole("button",{name,exact:true}).first();
async function click(name,container) {
  await btn(name,container).click();
  await desk.locator("[aria-busy]").first().waitFor({state:"detached"});
  await pg.locator('.league-manager[aria-busy]').waitFor({state:"detached"});
  const error=await desk.locator(".lm-error").allTextContents();
  if(error.length)throw Error(error.join(" "));
}
try {
  await pg.goto("https://test.local");
  await pg.locator("[data-open-league]").click();
  await desk.waitFor();
  await click("Try an exhibition");
  await click("Stream Helper book…");
  await desk.getByLabel("Mode name in Stream Helper").fill("Front Office Practice");
  await desk.getByRole("checkbox",{name:/I can share the book/}).check();
  await click("Save PRSH book…");
  const shared=await pg.evaluate(()=>window.exportedBook);
  assert.equal(shared.mode,"Front Office Practice");
  assert.deepEqual(Object.keys(shared).sort(),["mode","name","owners"]);
  assert.deepEqual(shared.owners.map(o=>[o.rio,o.code]),[["Summit","PIN"],["Harbor","HBR"]]);
  for (const o of shared.owners) {
    assert.deepEqual(Object.keys(o).sort(),["code","pixels","rio"]);
    assert.equal(Buffer.from(o.pixels,"base64").length,256*256*4);
  }
  if (process.env.PRSH_BOOK_INPUT) await fs.writeFile(process.env.PRSH_BOOK_INPUT,JSON.stringify(shared),{flag:"wx",mode:0o600});
  await click("Rio roster…");
  assert.match(await desk.locator(".lm-form").innerText(),/Rosters window of Project Rio 2\.3\.2[\s\S]*no uniforms/);
  await desk.getByLabel("Team logo").selectOption({label:stockLogos[5]});
  await click("Save roster…");
  const club=await pg.evaluate(()=>window.rioClub);
  assert.deepEqual([club.roster.Name,club.roster.Logo,club.roster.Players.length,club.roster.Bench.length],["Summit Pines",5,9,1]);
  assert.deepEqual(club.uniforms,{});
  const back=structuredClone(club.roster);
  [back.Players[0]["Fielding Position"],back.Players[1]["Fielding Position"]]=[back.Players[1]["Fielding Position"],back.Players[0]["Fielding Position"]];
  back.Players[3].Superstar=1;
  const give=doc=>desk.locator(".lm-file").filter({hasText:"Read a Rio roster"}).locator("input").setInputFiles({
    name:"Summit Pines.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(doc))});
  await give(back);
  await desk.getByText("Use the lineup from Rio for Summit Pines?").waitFor();
  assert.equal(await desk.locator(".lm-form tbody tr").count(),3);
  if (process.env.RIO_READ_SHOT) await pg.screenshot({path:process.env.RIO_READ_SHOT});
  await click("Use this lineup");
  assert.deepEqual(await desk.locator(".sd-entry tbody tr td:nth-child(3) select").evaluateAll(l=>l.slice(0,2).map(x=>+x.value)),
    back.Players.slice(0,2).map(p=>p["Fielding Position"]));
  await give(club.roster);
  await click("Use this lineup");
  const mixed=structuredClone(club.roster);
  mixed.Players[0].CharID=10;
  await give(mixed);
  assert.match(await desk.locator(".lm-error").first().innerText(),/keeps the old player ID/);
  assert.equal(await desk.locator(".sd-entry tbody tr").count(),9);
  const cedar=desk.getByRole("button",{name:"#24 · Cedar",exact:true}).first();
  const playerId=await cedar.getAttribute("title");
  await desk.getByLabel("Batting order for #24 · Cedar").selectOption("0");
  await pg.waitForFunction(()=>document.querySelector(".sd-entry tbody tr")?.innerText.includes("Cedar"));
  assert.equal(await cedar.getAttribute("title"),playerId);
  await desk.getByLabel("Position for #24 · Cedar").selectOption("6");
  await pg.waitForFunction(()=>document.querySelector(".sd-entry tbody tr td:nth-child(3) select").value==="6");
  await click("Schedule");
  await click("Set up game");
  await click("Review both teams");
  await click("Confirm lineup");
  await click("Build pack…");
  const build=await pg.evaluate(()=>window.built);
  await pg.getByText("League textures · 65 lines · Private test",{exact:true}).click();
  assert.equal(await pg.getByLabel("Private texture code").inputValue(),textureCode);
  await click("Copy 65 lines");
  assert.equal(await pg.evaluate(()=>window.copied),textureCode);
  assert.equal(build.lineup.away.players[0].playerId,playerId);
  assert.equal(build.hud["Away Roster 0"]["Fielding Position"],6);
  assert.equal(build.hud["Away Roster 0"].CharID,2);
  assert.equal(Object.keys(build.art).length,18);
  assert.equal(await desk.locator(".sd-preview .sd-detail").count(),7);
  await click("Close report");
  await click("Link live game…");
  await pg.evaluate(()=>window.hold=true);
  await btn("Watch first pitch…").click();
  await pg.waitForFunction(()=>!!window.stop);
  await click("Stop watching");
  await pg.evaluate(()=>window.hold=false);
  await click("Link live game…");
  await click("Watch first pitch…");
  await click("Link game");
  await click("OBS player labels…");
  await click("Start OBS labels…");
  await click("Done");
  assert.equal(await pg.evaluate(()=>window.obs.liveId),"cd123");
  await click("OBS controls");
  assert.equal(await desk.getByLabel("Private URL on this computer").inputValue(),"http://127.0.0.1:18200/example/");
  await click("Stop OBS labels");
  assert.equal(await pg.evaluate(()=>window.obs),null);
  await click("Game aborted");
  await click("Confirm abort");
  const cedarArt=async()=>{
    await click("Artwork");
    await desk.getByLabel("Apply to").selectOption("player");
    await desk.getByLabel("Character or player").selectOption(playerId);
  };
  await cedarArt();
  await desk.getByRole("button",{name:"Add PNGs…"}).waitFor();
  const design=await pg.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=64;
    canvas.getContext("2d").fillRect(9,9,30,30);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await desk.locator(".lm-file").filter({hasText:"Add PNGs"}).locator("input").setInputFiles({
    name:"far_t03_64x64.png",mimeType:"image/png",buffer:Buffer.from(design,"base64")});
  await click("Save changes");
  await desk.getByText("1 saved PNG",{exact:true}).waitFor();
  await click("Clubs");
  await click("Rio roster…");
  await desk.getByRole("checkbox",{name:/Include 1 uniform\./}).check();
  assert.notEqual(await desk.getByLabel("Team logo").inputValue(),"");
  if (process.env.RIO_SHOT) await pg.screenshot({path:process.env.RIO_SHOT});
  await click("Save roster…");
  const dressed=await pg.evaluate(()=>window.rioClub);
  const wearer=dressed.roster.Players.find(p=>p["Player ID"]===playerId);
  assert.match(wearer["Home Uniform"],/^cedar-24-[0-9a-f]{4}$/);
  assert.deepEqual(dressed.uniforms,{[wearer["Home Uniform"]]:{character:2,art:{kit:{},individual:{},playerOverlay:{"far_t03_64x64.png":design}}}});
  await cedarArt();
  await desk.getByRole("button",{name:"Clear selection"}).click();
  await click("Save changes");
  await desk.getByText("0 saved PNGs",{exact:true}).waitFor();
  await click("Trades");
  await click("Standings");
  await click("Season stats");
  await click("Back up season…");
  const json=await pg.evaluate(()=>window.backup);
  await desk.locator(".lm-file").filter({hasText:"Restore backup"}).locator("input").setInputFiles({name:"Season.json",mimeType:"application/json",buffer:Buffer.from(json)});
  await click("Restore copy");
  assert.equal(await desk.getByLabel("Active season").locator("option").count(),2);
  await click("Schedule");
  await click("Build pack…");
  assert.deepEqual(await pg.evaluate(()=>window.built),{...build,expectedHudSha256:"a".repeat(64),expectedPackSha256:"b".repeat(64)});
  await click("Close report");
  await pg.evaluate(()=>window.duplicate=true);
  await click("Build pack…");
  assert.equal(await btn("Link live game…").count(),0);
  await click("Close report");
  await click("Clubs");
  await click("Captain · #51 · Juniper");
  await click("Schedule");
  await click("Change lineup");
  const rio=desk.getByRole("combobox",{name:/Rio version/}),start=desk.getByRole("combobox",{name:/Start game/});
  await rio.selectOption("2.3.0");
  await start.selectOption("rosters");
  assert.equal(await rio.inputValue(),"2.3.2");
  assert.deepEqual(await rio.locator("option:disabled").allTextContents(),["2.3.1","2.3.0"]);
  await desk.getByRole("combobox",{name:/Start game/}).selectOption("menu");
  await click("Review both teams");
  await click("Confirm lineup");
  await pg.evaluate(()=>window.duplicate=false);
  await click("Build pack…");
  const menu=await pg.evaluate(()=>window.built);
  assert.equal(menu.lineup.startMethod,"menu");
  assert.equal(menu.hud,null);
  assert(!Object.hasOwn(menu,"expectedHudSha256"));
  await click("Close report");
  await click("+ New season");
  await desk.getByLabel("League and season").fill("January");
  await click("Create season");
  await click("Add club");
  await desk.getByLabel("Club",{exact:true}).fill("Club Delta");
  await desk.getByLabel("Code",{exact:true}).fill("DEL");
  await desk.getByLabel("Rio username").fill("Summit");
  for (let i=1;i<=10;i++) await desk.getByLabel("Character "+i,{exact:true}).selectOption(String(i-1));
  await click("Save ten players");
  assert.equal(await desk.locator(".sd-entry tbody tr").count(),9);
  await pg.setViewportSize({width:720,height:590});
  await click("+ New season");
  const file=async(label,name,buffer)=>desk.locator(".lm-file").filter({hasText:label}).locator("input").setInputFiles({
    name,mimeType:name.endsWith(".csv")?"text/csv":"application/json",buffer});
  await file("Import draft CSV","Practice.csv",await fs.readFile("docs/season-draft-template.csv"));
  await click("Import draft");
  assert.equal(await desk.getByLabel("Active season").locator("option").count(),4);
  const tmp=await fs.mkdtemp(path.join(tmpdir(),"league-flow-"));
  let v;
  try {
    const f=path.join(tmp,"art.json");
    execFileSync(process.execPath,["selftest/stock-roundtrip.mjs",f]);
    v=JSON.parse(await fs.readFile(f));
  } finally {await fs.rm(tmp,{recursive:true});}
  const doc=shareDesigns(v.lineup,{packSha256:"b".repeat(64),hudSha256:"a".repeat(64)},v.art,true);
  await pg.evaluate(()=>window.duplicate=false);
  await file("Open matchup","Matchup.designs.json",Buffer.from(JSON.stringify(doc)));
  await click("Verify and install…");
  await desk.getByRole("checkbox",{name:/Rio is closed/}).check();
  await click("Verify and install");
  const installed=await pg.evaluate(()=>window.installed);
  assert.equal(installed.expectedPackSha256,"b".repeat(64));
  assert.deepEqual(installed.art,v.art);
  await click("Close report");
  await click("Capture opening…");
  await click("Watch first pitch…");
  await click("OBS player labels…");
  await click("Start OBS labels…");
  await click("Done");
  assert.deepEqual(await pg.evaluate(()=>window.obs.lineup),v.lineup);
  const manual=structuredClone(v.lineup);
  manual.startMethod="menu";
  manual.away.players.forEach((p,i)=>p.captain=i===4);
  manual.away.players[0].superstar=true;
  await pg.evaluate(h=>window.menuOpening=h,v.hud);
  const native=shareDesigns(manual,{packSha256:"b".repeat(64),lineupSha256:"c".repeat(64)},v.art,true);
  await file("Open matchup","Menu.designs.json",Buffer.from(JSON.stringify(native)));
  await click("Verify and install…");
  await desk.getByRole("checkbox",{name:/Rio is closed/}).check();
  await click("Verify and install");
  const request=await pg.evaluate(()=>window.installed);
  assert.equal(request.expectedLineupSha256,"c".repeat(64));
  assert.equal(request.hud,null);
  assert.equal(request.lineup.away.players[0].superstar,true);
  await click("Close report");
  await click("Capture opening…");
  await click("Watch first pitch…");
  await click("OBS player labels…");
  await click("Start OBS labels…");
  await click("Done");
  assert.deepEqual(await pg.evaluate(()=>window.obs.lineup),manual);
  if (process.env.MSSB_SAMPLE) {
    const source=process.env.MSSB_SAMPLE;
    const read=async name=>JSON.parse(await fs.readFile(path.resolve(source,name)));
    const [match,proof,scored]=await Promise.all(["Matchup.json","away.json","five9.season.json"].map(read));
    const pending=structuredClone(scored);
    for(const key of ["liveId","pitching","result"]) delete pending.games[0][key];
    await file("Restore backup","Pilot.season.json",Buffer.from(JSON.stringify(pending)));
    await click("Restore copy");
    await pg.evaluate(data=>window.recorded=data,proof);
    await file("Open matchup","Matchup.json",Buffer.from(JSON.stringify(match)));
    await click("Capture opening…");
    await click("Watch first pitch…");
    await click("Back to Front Office");
    await file("Open matchup","Matchup.json",Buffer.from(JSON.stringify(match)));
    await click("Save result for organizer…");
    await click("Choose Rio folder…");
    const saved=await pg.evaluate(()=>window.proof);
    assert.deepEqual(saved,proof);
    await click("Save OBS final…");
    const card=await pg.evaluate(()=>window.finalCard);
    assert.deepEqual([card.away.runs,card.home.runs,card.practice],[29,1,true]);
    if (process.env.FINAL_SCORE_INPUT) await fs.writeFile(process.env.FINAL_SCORE_INPUT,JSON.stringify(card),{flag:"wx",mode:0o600});
    await click("Done");
    await click("Forget opening");
    await click("Forget");
    await click("Back to Front Office");
    await click("Schedule");
    await file("Use practice result","Private.json",Buffer.from(JSON.stringify(saved)));
    await click("Save rehearsal");
    await click("Back up season…");
    const copy=JSON.parse(await pg.evaluate(()=>window.backup));
    assert.deepEqual(copy.games[0],scored.games[0]);
    await click("Reset rehearsal");
    await click("Clear rehearsal");
    await click("Back up season…");
    const reset=JSON.parse(await pg.evaluate(()=>window.backup));
    assert(!reset.games[0].pitching && !reset.games[0].result && !reset.games[0].liveId);
    console.log("Recorded 3 vs 2 fixture passed receive, reopening, export, reconciliation, all 18 records, pitching and clearing.");
  }
  for (const [name,options] of [["menu",{menu:true}],["Quick Match",{rosters:true,sameHands:true}],["file",{}]]) {
    const {menu=false,rosters:quick=false}=options,f=fixture(options),fastReset=!menu && !quick;
    const bytes=value=>Buffer.from(JSON.stringify(value));
    await file("Restore backup","Stream.season.json",bytes(f.book));
    await click("Restore copy");
    await click("Schedule");
    for (const action of ["Import result…","Link live game…","Use practice result…"]) assert.equal(await btn(action).count(),0);
    if (quick) {
      await click("View lineup");
      await desk.getByText("Check the order of these copies in the lobby",{exact:true}).waitFor();
      await click("Close");
    }
    f.hud["Home Score"]=f.report.Events.at(-1)["Home Score"]=3;
    f.report["Home Score"]=4;
    f.report.Events.at(-1).RBI=1;
    const pair=[];
    for (const side of ["away","home"]) {
      await pg.evaluate(data=>window.recorded=data,{opening:f.opening,hud:f.hud,report:f.report});
      await file("Open matchup","Matchup.json",bytes(f.matchup));
      if (quick) {
        await desk.getByText("#19 Beacon and #63 Jetty are both DK with the same hands.",{exact:false}).first().waitFor();
        await desk.getByText("Home team: Harbor · Stadium: DK's Jungle · Innings: 9 · Star skills: on · Mercy: off",{exact:true}).waitFor();
        await desk.getByText("Something does not work",{exact:true}).click();
        await desk.getByText("“This Game Mode doesn't allow Quick Match.”",{exact:false}).waitFor();
        await click("Save Harbor Lights for Rio…");
        const {roster,uniforms}=await pg.evaluate(()=>window.rioClub);
        assert.deepEqual([roster.Name,roster.Logo,roster.Players.length,uniforms],["Harbor Lights",0,9,{}]);
        if (process.env.QUICK_SHOT && side==="away") {
          await pg.setViewportSize({width:1320,height:2600});
          await pg.screenshot({path:process.env.QUICK_SHOT});
          await pg.setViewportSize({width:720,height:590});
        }
      }
      await click("Capture opening…");
      await click("Watch first pitch…");
      if (quick) await desk.getByText("Matched by batting order. Rio's files have no player IDs.",{exact:true}).waitFor();
      await click("Save result for organizer…");
      await desk.getByRole("combobox",{name:/Who streamed/}).selectOption(side);
      await click("Choose Rio folder…");
      const saved=await pg.evaluate(()=>window.proof);
      assert.equal(Object.hasOwn(saved,"capture"),fastReset);
      assert.deepEqual(saved,makeProof(f.matchup,side,f.opening,f,saved.capture));
      await click("Save OBS final…");
      const card=await pg.evaluate(()=>window.finalCard);
      assert.deepEqual([card.away.runs,card.home.runs,card.practice],[3,4,false]);
      assert.deepEqual(Object.keys(card.away).sort(),["code","name","runs"]);
      await click("Done");
      pair.push({name:side+".json",mimeType:"application/json",buffer:bytes(saved)});
      await click("Forget opening");
      await click("Forget");
      await click("Back to Front Office");
    }
    await click("Schedule");
    const choose=desk.locator(".lm-file").filter({hasText:"Compare both results"}).locator("input");
    await choose.setInputFiles([pair[0],{...pair[0],name:"copy.json"}]);
    await desk.locator(".lm-error").waitFor();
    assert.equal(await btn("Record result").count(),0);
    await choose.setInputFiles(pair.reverse());
    await btn("Record result").waitFor();
    assert.equal(await desk.getByText("Loaded from HUD · Start checked",{exact:true}).count(),Number(fastReset));
    if (quick) {
      if (process.env.QUICK_IMPORT_SHOT) await pg.screenshot({path:process.env.QUICK_IMPORT_SHOT});
      await btn("Record result").click();
      await desk.getByText(/Ask both players about the copies first/).waitFor();
      await desk.getByRole("checkbox",{name:/Both players told me/}).check();
    }
    await click("Record result");
    assert.equal(await btn("Record result").count(),0);
    assert.equal(await btn("Compare both results…").count(),0);
    await click("Back up season…");
    const saved=JSON.parse(await pg.evaluate(()=>window.backup)).games[0];
    assert.equal(saved.result.lines.length,18);
    assert.equal(saved.liveId,f.opening.GameID);
    assert.equal(saved.result.rehearsal,false);
    assert.equal(!!saved.result.proof,fastReset);
    assert.deepEqual([saved.result.matchedBy,saved.result.orderConfirmed],["battingOrder",quick ? true : undefined]);
    if (!fastReset) assert.equal(await btn("Stream Helper credit…").count(),0);
    else {
      const credit=desk.locator(".lm-file").filter({hasText:"Stream Helper credit"}).locator("input");
      const changed=JSON.parse(pair[0].buffer);
      changed.report["Character Game Stats"]["Away Roster 0"]["Offensive Stats"]["At Bats"]++;
      for (const files of [[pair[0],{...pair[0],name:"copy.json"}],[{...pair[0],buffer:bytes(changed)},pair[1]]]) {
        await credit.setInputFiles(files);
        await desk.locator(".lm-error").waitFor();
        assert.equal(await btn("Write credit file").count(),0);
      }
      for (const title of ["Credit file written","This credit file already exists"]) {
        await credit.setInputFiles(pair);
        await click("Write credit file");
        await desk.getByRole("heading",{name:title,exact:true}).waitFor();
        await click("Close");
      }
      const {lineup,statement}=await pg.evaluate(()=>window.credit);
      assert.deepEqual(lineup,saved.lineup);
      assert.equal(statement.creditId,saved.result.proof.creditId);
      assert.equal(statement.report["Loaded from HUD"],1);
    }
    await click("View lineup");
    await pg.evaluate(()=>window.finalCard=null);
    await click("Save OBS final…");
    const card=await pg.evaluate(()=>window.finalCard);
    assert.deepEqual([card.away.runs,card.home.runs,card.practice],[3,4,false]);
    await click("Close");
    console.log("Synthetic two-streamer reports passed",name+",","both sides, duplicate refusal, comparison and single save.");
  }
  if (process.env.MSSB_HISTORY) {
    const read=name=>fs.readFile(path.join(process.env.MSSB_HISTORY,name));
    const schedule=await read("Season-2-Practice.season.json");
    const original=JSON.parse(schedule);
    const uuidByLabel=b=>Object.fromEntries(b.teams.flatMap(t=>[...t.rows,b.reserves[t.league.teamId]].map(r=>[r.label,r.playerId])));
    const keys=uuidByLabel(original);
    assert.equal(new Set(Object.values(keys)).size,140);
    assert(keys["DK 381"] && keys["DK 382"] && keys["DK 361"] && keys["DK 363"]);
    await click("+ New season");
    await file("Import draft CSV","Season-2-rosters.csv",await read("Season-2-rosters.csv"));
    await click("Import draft");
    await click("Back up season…");
    const imported=JSON.parse(await pg.evaluate(()=>window.backup));
    assert.deepEqual(uuidByLabel(imported),keys);
    assert.deepEqual(imported.hands,original.hands);
    const owners=b=>b.teams.map(t=>[t.league.abbreviation,b.venues[t.league.teamId]]);
    assert.deepEqual(owners(imported),owners(original));
    await file("Restore backup","Season-2-Practice.season.json",schedule);
    await click("Restore copy");
    await click("Season stats");
    assert.equal(await desk.locator(".lm-player").count(),0);
    await click("Back up season…");
    assert.deepEqual(JSON.parse(await pg.evaluate(()=>window.backup)),{...original,name:original.name+" · Copy"});
    console.log("Historical import and restore passed. Checked 140 unique local IDs, 14 rights, 4 DKs and 273 empty practice games.");
  }
  if (process.env.MSSB_REHEARSALS) {
    for (const [name,count] of [["Five-DK-Rehearsal",1],["Trade-Rehearsal",2],["All-Characters",7],["Season-2-Rehearsal",1]]) {
      const filename=name+".season.json";
      const bytes=await fs.readFile(path.join(process.env.MSSB_REHEARSALS,filename));
      const book=JSON.parse(bytes);
      const played=book.games.filter(g=>g.result);
      assert.equal(played.length,count);
      assert.equal(new Set(played.map(g=>g.result.gameId)).size,count);
      for(const game of played){
        assert.equal(game.result.rehearsal,true);
        const expected=["away","home"].flatMap(s=>game.lineup[s].players.map(p=>[p.playerId,game[s]]));
        assert.equal(new Set(expected.map(([id])=>id)).size,18);
        assert.equal(game.result.lines.length,18);
        assert.deepEqual(game.result.lines.map(p=>[p.id,p.teamId]).sort(),expected.sort());
      }
      await file("Restore backup",filename,bytes);
      await click("Restore copy");
      await click("Standings");
      assert.equal(await desk.locator("tbody tr").count(),book.teams.length);
      await click("Season stats");
      assert.equal(await desk.locator(".lm-player").count(),0);
      await click("Back up season…");
      assert.deepEqual(JSON.parse(await pg.evaluate(()=>window.backup)),{...book,name:book.name+" · Copy"});
      console.log(filename,"restored with",count,"practices. All active IDs retained. No season totals.");
    }
  }
  if (process.env.MSSB_FULL_SEASON) {
    const backup=await fs.readFile(process.env.MSSB_FULL_SEASON);
    const sample=JSON.parse(backup);
    assert.equal(sample.games.length,273);
    const player=sample.trades[0].moves[0].playerId;
    const lines=sample.games.flatMap(game=>game.result.lines.filter(p=>p.id===player));
    assert(new Set(lines.map(p=>p.teamId)).size>=2);
    await file("Restore backup","Simulation.season.json",backup);
    await click("Restore copy");
    await click("Standings");
    assert.equal(await desk.locator("tbody tr").count(),14);
    await click("Season stats");
    assert.equal(await desk.locator(".lm-player").count(),140);
    await desk.locator('.lm-player[title="'+player+'"]').click();
    const rows=await desk.locator(".lm-form tbody tr").evaluateAll(rows=>rows.map(r=>r.cells[1].textContent));
    const code=id=>sample.teams.find(t=>t.league.teamId===id).league.abbreviation;
    assert.deepEqual(rows,lines.map(l=>code(l.teamId)));
    await click("Close history");
    await click("Back up season…");
    assert.deepEqual(JSON.parse(await pg.evaluate(()=>window.backup)),{...sample,name:sample.name+" · Copy"});
    console.log("Simulation restore passed. Checked all 140 player rows, a trade history and all 273 games after backup.");
  }
  assert.deepEqual(errors,[]);
  console.log("PASS. Open, sample, batting, field, snapshot, export request, art, trades, standings, backup, restore, registration, draft CSV, live watch, cancel, duplicate hold, transfer, install and OBS requests. Fast Reset and menu pilot. Tauri mocked.");
} catch(e) {
  console.log("UI failure",e.message.slice(0,360),e.stack.slice(0,440));
  console.log((await pg.locator(".lm-note, .tourney-status").allTextContents()).join(" ").slice(-320));
  console.log((await pg.locator(".lm-form").allInnerTexts()).join(" ").slice(-320));
  process.exitCode=1;
} finally {await browser.close();}
