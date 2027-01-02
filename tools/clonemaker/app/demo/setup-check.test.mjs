// The setup checklist in the real window styles, with a mocked computer. SHOTS=folder saves pictures.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {publicSeason} from "../../../league-host/src/public-season.mjs";
import {buildPage} from "../../../league-host/src/pages.mjs";
import {nextOpponent} from "../ui/setup-check.mjs";

const base=fileURLToPath(new URL("../ui",import.meta.url));
const season=publicSeason(JSON.parse(await fs.readFile(new URL("../../../league-host/example/season.json",import.meta.url),"utf8")));
const clubId=season.games.find(g=>!g.result).away;
const league={id:season.id,site:"https://league.example",clubId,manifest:buildPage(season,"manifest"),season:buildPage(season,""),rosters:{},stale:false};
for (const id of [clubId,nextOpponent(league)]) league.rosters[id]=buildPage(season,"rosters/"+id+".json");
league.manifest.rio={version:"2.3.2",tag_set_id:41};

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || chromium.executablePath(),headless:true});
const pg=await browser.newPage({viewport:{width:1320,height:780}});
pg.setDefaultTimeout(3500);
const errors=[];
pg.on("pageerror",e=>errors.push(e.message));
await pg.route("**/*",async r=>{
  const url=new URL(r.request().url()), p=path.resolve(base,url.pathname.slice(1) || "index.html");
  if (url.origin!=="https://test.local" || !p.startsWith(base+"/")) return r.abort();
  const body=await fs.readFile(p).catch(()=>null);
  if (!body) return r.fulfill({status:404});
  // Only the styles of the window. The checklist is put in below.
  if (p.endsWith("index.html")) return r.fulfill({contentType:"text/html",
    body:"<!DOCTYPE html><html><head>"+body.toString().match(/<link rel="stylesheet"[^>]*>/g).join("")+"</head><body></body></html>"});
  return r.fulfill({body,contentType:p.endsWith(".mjs") ? "text/javascript" : p.endsWith(".css") ? "text/css" : "font/ttf"});
});
const shot=async (name,top=true)=>{
  if (!process.env.SHOTS) return;
  if (top) await pg.locator(".lm-panel").evaluate(p=>{p.scrollTop=0;});
  await pg.screenshot({path:path.join(process.env.SHOTS,name+".png")});
};
const check=pg.locator(".sc-check"), head=check.locator(".sc-head h3");
const state=id=>check.locator(`[data-check=${id}] .sc-state`).textContent();
const headline=text=>pg.waitForFunction(t=>document.querySelector(".sc-head h3")?.textContent===t,text);
const focus=()=>pg.evaluate(()=>window.dispatchEvent(new Event("focus")));

await pg.goto("https://test.local");
const mount=(more={},confirmed=null)=>pg.evaluate(async ({league,more,confirmed})=>{
  const {setupCheck}=await import("/setup-check.mjs");
  const tag=(type,text="",cls="")=>{const n=document.createElement(type);if (text!=="") n.textContent=text;n.className=cls;return n;};
  const group=(cls,...nodes)=>{const n=tag("div","",cls);n.append(...nodes);return n;};
  window.calls ??=[];
  window.seen ??={folder:"none",path:null,places:["/home/player/.project-rio"],inside:null,disc:{state:"none",name:null}};
  const invoke=async (op,arg)=>{
    window.calls.push(op);
    if (window.broken) throw "no answer";
    if (op==="check_setup") {window.asked=arg.rosters;return structuredClone(window.seen);}
    if (op==="use_usual_rio_folder") {
      window.used=arg.path;
      window.seen={...window.seen,folder:"found",path:arg.path,places:[],inside:{lastGame:{state:"none",version:null},rostersFolder:true,
        rosters:["missing","missing"],oldCode:false,oldPack:true}};
      return arg.path;
    }
    if (op==="choose_setup_disc") {
      window.seen.disc={state:"unchecked",name:"Mario Superstar Baseball (USA).iso"};
      return true;
    }
    if (op==="check_setup_disc") {
      await new Promise(done=>{window.discRead=done;});
      window.seen.disc.state="original";
    }
  };
  const note=tag("p");
  const message=(text="")=>{note.textContent=text;};
  const button=(text,fn)=>{const b=tag("button",text);b.type="button";b.onclick=async()=>{try {await fn();} catch (e) {message(String(e));}};return b;};
  document.querySelector("dialog")?.remove();
  const dialog=tag("dialog","","league-manager"), page=group("lm-page");
  const rail=group("lm-rail",tag("strong","Sample League"));
  dialog.append(group("lm-header",tag("strong","Front Office")),group("lm-main",rail,group("lm-panel",note,page)));
  page.append(tag("h2","My league"),setupCheck({tag,group,button,invoke,message,...(confirmed ? {gameRosters:()=>confirmed} : {})},{...league,...more}));
  document.body.append(dialog);
  dialog.showModal();
},{league,more,confirmed});

try {
  await pg.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>{window.copied=t;}}}));
  await pg.evaluate(()=>window.addEventListener("rio-folder-changed",()=>{window.folderEvents=(window.folderEvents ?? 0)+1;}));
  await mount();
  await headline("3 things to do before you play");
  await shot("1-new-player");
  await check.getByRole("button",{name:"Use this folder"}).click();
  await pg.waitForFunction(()=>document.querySelector("[data-check=folder] .sc-state").textContent==="Ready");
  assert.equal(await pg.evaluate(()=>window.used),"/home/player/.project-rio");
  assert.equal(await pg.evaluate(()=>window.folderEvents),1);
  assert.equal(await state("roster"),"To do");
  assert.equal(await state("old"),"Good to know");
  assert.equal(await state("version"),"Check yourself");

  // The window stays usable while the disc is read, and it is read once.
  await check.getByRole("button",{name:"Choose your disc…"}).click();
  await pg.waitForFunction(()=>window.discRead);
  assert.match(await check.locator("[data-check=disc]").textContent(),/Checking your disc/);
  await shot("2-in-progress");
  await focus();
  await check.getByRole("button",{name:"Check again"}).click();
  await pg.evaluate(()=>window.discRead());
  await pg.waitForFunction(()=>document.querySelector("[data-check=disc] .sc-state").textContent==="Ready");
  assert.equal(await pg.evaluate(()=>window.calls.filter(c=>c==="check_setup_disc").length),1);

  // Something changed in Rio, and the player comes back.
  await pg.evaluate(()=>Object.assign(window.seen.inside,{rosters:["same","missing"],oldPack:false,lastGame:{state:"found",version:"2.3.2"}}));
  await focus();
  // Ready: folded to the top line. It stays as the player leaves it.
  const folded=()=>check.locator("details").evaluate(d=>!d.open);
  await headline("You're ready to play");
  assert.equal(await folded(),true);
  await shot("3-ready");
  await head.click();
  assert.equal(await folded(),false);
  // One row for each ready line, also with a long path
  await pg.evaluate(()=>{window.seen.path="/home/player/"+"long-folder-name/".repeat(20);});
  await focus();
  await pg.waitForFunction(()=>/long/.test(document.querySelector("[data-check=folder]").textContent));
  for (const row of await check.locator(".sc-done").all()) assert.ok((await row.boundingBox()).height<50);
  // Nothing new: the list stays the same, with the keyboard focus.
  const again=check.getByRole("button",{name:"Choose another disc…"});
  await again.focus();
  await focus();
  await pg.waitForTimeout(100);
  assert.ok(await again.evaluate(b=>b===document.activeElement));
  // My next game tells that it wrote the rosters.
  await pg.evaluate(()=>{window.seen.inside.rosters[1]="same";window.dispatchEvent(new Event("rio-rosters-changed"));});
  await pg.waitForFunction(()=>document.querySelector("[data-check=opponent] .sc-state").textContent==="Ready");

  await check.getByRole("button",{name:"Copy for the organizer"}).click();
  await check.getByText("Copied.").waitFor();
  const copied=await pg.evaluate(()=>window.copied);
  assert.match(copied,/^Front Office, setup check: You're ready to play\n/);
  assert.ok(!/player\/|home|\.iso/.test(copied));
  await check.getByRole("button",{name:"Copy for the organizer"}).scrollIntoViewIfNeeded();
  await shot("7-copied",false);
  await pg.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error("no");};});
  await check.getByRole("button",{name:"Copy for the organizer"}).click();
  assert.equal(await check.getByLabel("Text for the organizer").inputValue(),copied);

  // Everything wrong, in a small window
  await pg.evaluate(()=>{window.seen={folder:"found",path:"/home/player/games/"+"long-folder-name/".repeat(9)+"User",places:[],
    inside:{lastGame:{state:"found",version:"2.3.0"},rostersFolder:false,rosters:["different","both"],oldCode:true,oldPack:true},
    disc:{state:"changed",name:"MSSB with clones.iso"}};});
  await focus();
  await headline("3 things to do before you play");
  assert.equal(await folded(),false);
  // The text that was copied before does not fit any more.
  assert.equal(await check.getByLabel("Text for the organizer").count(),0);
  await shot("4-problems");
  await check.locator("[data-check=mode]").scrollIntoViewIfNeeded();
  await shot("5-problems-end",false);
  await pg.setViewportSize({width:640,height:560});
  assert.ok(await pg.evaluate(()=>{const p=document.querySelector(".lm-panel");return p.scrollWidth<=p.clientWidth;}),"no sideways scrolling");
  await shot("6-small-window");
  await pg.setViewportSize({width:1320,height:780});

  // Names from the website are text.
  const clubs=league.manifest.clubs.map(c=>({...c,name:"<img src=x onerror=alert(1)>"}));
  await mount({manifest:{...league.manifest,clubs}});
  await headline("3 things to do before you play");
  assert.equal(await check.locator("img").count(),0);
  assert.match(await check.locator("[data-check=roster]").textContent(),/<img src=x/);

  // The confirmed lineups of a matchup file count more than the website's.
  await mount();
  await headline("3 things to do before you play");
  assert.deepEqual(await pg.evaluate(()=>window.asked),Object.values(league.rosters));
  await mount({},{opponent:null,files:[{Name:"Confirmed"}]});
  await headline("3 things to do before you play");
  assert.deepEqual(await pg.evaluate(()=>window.asked),[{Name:"Confirmed"}]);
  assert.equal(await check.locator("[data-check=opponent]").count(),0);

  // A failed check never leaves an old "ready" on top.
  await pg.evaluate(()=>{window.broken=true;});
  await focus();
  await headline("Front Office could not check this computer");
  await pg.evaluate(()=>{window.broken=false;});
  await check.getByRole("button",{name:"Check again"}).click();
  await headline("3 things to do before you play");

  // Gone from the page, gone from the work
  await pg.evaluate(()=>{document.querySelector("dialog").remove();window.dispatchEvent(new Event("focus"));window.calls=[];});
  await focus();
  await pg.waitForTimeout(50);
  assert.deepEqual(await pg.evaluate(()=>window.calls),[]);
  assert.deepEqual(errors,[]);
  console.log("The setup checklist passed.");
} finally {
  await browser.close();
}
