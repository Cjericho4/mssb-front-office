// "My league" in a browser: real pages of the league website, real storage, mocked Tauri.
// Set MY_LEAGUE_SHOTS to a folder for screenshots.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {exampleSeason,leagueSite,siteUrl,swapPlayers} from "../selftest/league-site-fixture.mjs";

process.chdir(fileURLToPath(new URL("..",import.meta.url)));
const base=path.resolve("ui"), shots=process.env.MY_LEAGUE_SHOTS;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath(),headless:true});
const pg=await browser.newPage({viewport:{width:1320,height:780}});
pg.setDefaultTimeout(3500);
const errors=[], csp=JSON.parse(await fs.readFile("tauri.conf.json","utf8")).app.security.csp;
pg.on("pageerror",e=>errors.push(e.message));
pg.on("console",m=>{ if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
pg.on("dialog",d=>{ errors.push("dialog: "+d.message()); d.dismiss(); });
await pg.route("**/*",async r=>{
  const url=new URL(r.request().url());
  if (url.origin!=="https://test.local") { errors.push("The page asked for "+url); return r.abort(); }
  const file=path.resolve(base,url.pathname.slice(1) || "index.html");
  const body=file.startsWith(base+"/") && await fs.readFile(file).catch(()=>null);
  if (!body) return r.fulfill({status:404});
  const html=file.endsWith(".html");
  return r.fulfill({contentType:html ? "text/html" : file.endsWith("js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : undefined,
    headers:{"Content-Security-Policy":csp},
    body:html ? body.toString().replace(/<script type="module" src="(app.js|rio-teams.mjs)"><\/script>/g,"") : body});
});

const season=exampleSeason(), evil="<img src=x onerror=alert(1)>";
season.clubs[5].name=evil;
const other={...structuredClone(season),id:"88888888-2222-4333-8444-555555555555",name:"Harbor Cup 2027"};
const sites={[siteUrl]:leagueSite(season),"https://harbor-cup.example":leagueSite(other)};
const opened=[];
let hold=null, ready=false;
await pg.exposeFunction("tauriInvoke",async(op,arg)=>{
  if (op==="launch_options") return {selftest:false};
  if (op==="sources" || op==="stat_schema") return [];
  if (op==="open_league_site") return void opened.push(arg);
  if (op==="check_setup") return ready ? {folder:"found",path:"/home/player/.project-rio",places:[],disc:{state:"original",name:"game.iso"},
    inside:{lastGame:{state:"found",version:"2.3.2"},rostersFolder:true,rosters:["same","same"],oldCode:false,oldPack:false}} :
    {folder:"none",path:null,places:["/home/player/.project-rio"],inside:null,disc:{state:"none",name:null}};
  if (op!=="read_league_site") return null;
  if (hold) await hold;
  try { return {ok:await (sites[arg.site]?.read(arg) ?? Promise.reject("The website cannot be reached. Check the address and your internet connection."))}; }
  catch (e) { return {error:String(e)}; }
});
await pg.addInitScript(()=>{
  // Tauri rejects with a text, not with an Error.
  window.__TAURI__={core:{Channel:class {},invoke:async(op,arg)=>{
    const answer=await window.tauriInvoke(op,arg);
    if (answer?.error) throw answer.error;
    return answer?.ok ?? answer;
  }},event:{listen:async()=>()=>{}},dialog:{}};
});

const screen=pg.locator(".my-league"), btn=name=>screen.getByRole("button",{name,exact:true});
const shot=async name=>{ if (shots) await pg.screenshot({path:path.join(shots,name+".png")}); };
const open=()=>pg.locator("[data-open-my-league]").click();
const text=()=>screen.locator(".lm-panel").innerText();
const saw=words=>screen.getByText(words).first().waitFor();
const join=async link=>{ await screen.getByLabel("Address of your league's website").fill(link); await btn("Find my league").click(); };
const nameOf=id=>season.clubs.find(c=>c.id===id).name;
const [own,rival]=season.clubs.map(c=>c.id), link=siteUrl+"/s/"+season.id+"/club/"+own;

try {
  await pg.goto("https://test.local");
  await shot("0-menu");
  await open();
  await saw("Join your league");
  await shot("1-join");

  await join("my league");
  await saw("Paste the whole address of your league's website.");
  await join("nobody.example");
  await saw("The website cannot be reached.");
  assert.equal(await screen.locator(".lm-error").count(),1);

  // The front page: no club is chosen yet.
  await join("  sample-league.example/ ");
  await saw("Which club is yours?");
  assert.equal(await btn("Join").isDisabled(),true);
  assert.equal(await screen.locator(".lm-club").count(),6);
  // A name from the website is text, whatever is in it.
  assert.equal(await screen.locator("img").count(),0);
  assert.ok((await text()).includes(evil));
  await btn("Back").click();
  // A club's page: that club is chosen.
  await join(link);
  await saw("Which club is yours?");
  assert.match(await screen.locator(".lm-club[aria-pressed=true]").innerText(),new RegExp(nameOf(own)));
  await shot("2-choose-club");
  await btn("Join with "+nameOf(own)).click();
  await saw("You joined "+season.name+".");
  // The setup check is open while something is left to do. Then only its top line stays.
  const unfolded=()=>screen.locator(".sc-check details").evaluate(d=>d.open);
  await saw("3 things to do before you play");
  assert.equal(await unfolded(),true);
  await shot("3a-setup-open");
  ready=true;
  await pg.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await saw("You're ready to play");
  assert.equal(await unfolded(),false);
  await shot("3-my-league");
  const rows=await screen.locator(".sd-pair .lm-table").last().locator("tbody tr").allInnerTexts();
  assert.equal(rows.length,10);
  const first=season.players[season.clubs[0].lineup[0].player];
  assert.ok(rows[0].includes(first.name) && rows[0].includes(first.number) && rows[0].includes("DK"));
  assert.equal(await screen.locator(".ml-own").innerText().then(t=>t.includes(nameOf(own))),true);
  await btn("Open website").click();
  assert.deepEqual(opened,[{site:siteUrl,season:season.id,club:own}]);

  // Nothing new, then a trade, a result and a moved game.
  await btn("Refresh").click();
  await saw("Updated. Nothing is new for your club.");
  const next=swapPlayers(season,[own,4],[rival,4]), mine=next.games.filter(g=>!g.result && (g.away===own || g.home===own));
  mine[0].result={...structuredClone(next.games.find(g=>g.result).result),away:6,home:4};
  mine[1].round="Week 9 · Game 2";
  mine[1].week=9;
  sites[siteUrl].publish(next);
  await btn("Refresh").click();
  await saw("Updated. You see below what is new.");
  const news=await screen.locator(".ml-news").innerText();
  assert.match(news,/Trade: .+ came from Lantern Bay Herons\./);
  assert.match(news,/Trade: .+ went to Lantern Bay Herons\./);
  assert.match(news,/You (won 6–4|lost 4–6): /);
  assert.match(news,/Game moved: .+ is now Week 9 · Game 2\./);
  await shot("4-what-is-new");

  // A second league, from another website.
  await btn("Join another league").click();
  await join("Join us: https://harbor-cup.example/s/"+other.id+"/club/"+rival);
  await saw("Which club is yours?");
  await btn("Join with "+nameOf(rival)).click();
  await saw("You joined Harbor Cup 2027.");
  assert.equal(await screen.locator(".lm-nav").count(),2);

  // Without internet, after a restart and after 15 minutes.
  for (const site of Object.values(sites)) site.down="The website cannot be reached. Check the address and your internet connection.";
  sites[siteUrl].asked.length=0;
  await pg.clock.install({time:Date.now()+20*60*1000});
  await pg.reload();
  await open();
  await saw("Could not update.");
  assert.match(await text(),/You see the copy from/);
  assert.equal(await screen.locator(".lm-error").count(),0);
  await screen.locator(".lm-nav").first().click();
  await screen.locator("h2").getByText(nameOf(own)).waitFor();
  await saw("Could not update.");
  assert.ok(sites[siteUrl].asked.length>0);
  assert.match(await text(),/Trade: /);
  await shot("5-offline");

  // The next season does not replace this one. It is offered.
  for (const site of Object.values(sites)) site.down=null;
  const second={...structuredClone(next),id:"99999999-2222-4333-8444-555555555555",name:"Sample League · Season 2",games:[],trades:[]};
  sites[siteUrl].publish(second);
  await btn("Refresh").click();
  await saw("The website also has Sample League · Season 2.");
  assert.equal(await screen.getByText("Could not update.").count(),0);
  await shot("6-newer-season");
  await btn("Look at Sample League · Season 2").click();
  await saw("Which club is yours?");
  await btn("Back").click();

  // A slow website does not block the screen. Leaving in the meantime counts.
  let release;
  hold=new Promise(done=>{ release=done; });
  await screen.locator(".lm-nav").first().click();
  await btn("Refresh").click();
  await btn("Updating…").waitFor();
  await btn("Leave").click();
  await saw("Nothing changes on the website.");
  await shot("7-leave");
  await btn("Leave league").click();
  await saw("You left "+season.name+".");
  hold=null;
  release();
  await pg.clock.runFor(1000);
  assert.equal(await screen.locator(".lm-nav").count(),1);

  // An organizer's seasons live in another database and do not know about this.
  const names=await pg.evaluate(async()=>(await indexedDB.databases()).map(d=>d.name));
  assert.ok(names.includes("MSSB Joined leagues"));
  await btn("Close").click();
  await pg.locator("[data-open-league]").click();
  const manager=pg.locator(".league-manager:not(.my-league)");
  await manager.getByText("From draft night to game day").waitFor();
  await shot("8-front-office");
  await manager.getByRole("button",{name:"My league",exact:true}).first().click();
  await screen.locator("h2").getByText(nameOf(rival)).waitFor();
  assert.equal(await manager.count(),0);
  await btn("Leave").click();
  await btn("Leave league").click();
  await saw("Join your league");
  // Everything fits into the smallest window, also in the dark theme.
  const narrow=async name=>{
    await pg.setViewportSize({width:640,height:560});
    assert.ok(await screen.evaluate(d=>[...d.querySelectorAll(".lm-panel,.lm-page,.lm-header,.lm-rail")].every(n=>n.scrollWidth<=n.clientWidth+1)),name);
    await shot(name);
    await pg.setViewportSize({width:1320,height:780});
  };
  await narrow("9-narrow-join");
  ready=false;
  await pg.evaluate(()=>{ document.documentElement.dataset.theme="night"; });
  await join(link);
  await saw("Which club is yours?");
  await btn("Join with "+nameOf(own)).click();
  await saw("3 things to do before you play");
  await narrow("9-narrow-first-visit");
  ready=true;
  await pg.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await saw("You're ready to play");
  await narrow("9-narrow-ready");
  await shot("10-dark");
  // The order of the page: setup, next game, then the tables.
  const order=await screen.evaluate(d=>[...d.querySelectorAll("h3")].map(h=>h.textContent)
    .filter(t=>["You're ready to play","Your next game","Standings","Your roster"].includes(t)));
  assert.deepEqual(order,["You're ready to play","Your next game","Standings","Your roster"]);
  await screen.getByText("Standings",{exact:true}).scrollIntoViewIfNeeded();
  await screen.locator(".sd-pair").last().evaluate(n=>n.scrollIntoView({block:"start"}));
  await shot("11-standings-and-roster");
  assert.deepEqual(errors,[]);
  console.log("My league works: join, news, two leagues, offline, newer season, leave.");
} catch (e) {
  await shot("failed");
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
