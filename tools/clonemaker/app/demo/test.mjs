import {chromium} from "playwright-core";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || chromium.executablePath(),args:["--disable-background-networking"]});
try{
for(const [width,height] of [[1366,900],[390,844],[320,700],[768,980]]){
 if(process.env.PREVIEW && width!==Number(process.env.PREVIEW))continue;
 const p=await browser.newPage({viewport:{width,height},offline:true});
 p.setDefaultTimeout(1600);
 const errors=[];
 p.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
 p.on("console",e=>{if(e.type()==="error")errors.push(e.text())});
 p.on("request",r=>{if(!r.url().startsWith("file:"))errors.push(r.url());});
 await p.goto(new URL("Front-Office-Demo.html",import.meta.url).href);
 const click=(a,id)=>p.locator('[data-do="'+a+'"]'+(id===undefined?'':'[data-id="'+id+'"]')).first().click();
 const txt=s=>p.locator(s).innerText();
 const fit=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 const pick=n=>p.getByRole("button",{name:"Select "+n+" number",exact:false}).click();
 await fit();
 assert.equal(await p.locator(".shirts button").count(),5);
 assert.match(await txt(".bio"),/Cedar/);
 if(process.env.PREVIEW && width===Number(process.env.PREVIEW)) {
   if(process.env.TRIAL){await click("step",2);await p.locator(".trial").scrollIntoViewIfNeeded();}
   console.log((await p.screenshot({type:"jpeg",quality:70})).toString("base64"));
   break;
 }
 const baseline=await txt(".line"),identity=await txt(".identity");
 await p.selectOption('[data-action="order"]',"1");
 await p.selectOption('[data-action="position"]',"6");
 assert.match(await txt('[aria-pressed=true]'),/2nd · LF/);
 await click("trade");
 assert.match(await txt(".bio"),/HARBOR LIGHTS/i);
 assert.equal(await txt(".line"),baseline);assert.equal(await txt(".identity"),identity);
 await click("bench");assert.match(await txt(".moves"),/bench/);
 await click("return");await click("undo");await click("undo");
 await p.locator("summary").click();
 assert.equal(await p.locator("tbody tr").count(),20);
 await fit();
 await click("step",1);await fit();
 await click("check",0);await click("check",1);
 assert.match(await txt(".verdict"),/Starting files match/);
 await fit();
 const preview=p.locator('[data-do="preview"]');
 assert.equal(await preview.count(),5);
 for(const button of await preview.all()){
   const [name,number]=(await button.innerText()).split(" ");
   await button.click();
   const pairs=await p.locator(".duo").allTextContents();
   assert.equal(pairs.length,2);
   assert.equal(pairs[0],pairs[1]);
   assert(pairs[0].includes(number+" "+name));
   assert((await p.locator(".duo>div:first-child span").first().innerText()).includes("DK"));
   await fit();
 }
 await click("stale");assert.match(await txt(".verdict"),/Lineups differ/);
 assert.equal(await p.locator(".duo").count(),0);
 await click("stale");await click("check",1);assert.match(await txt(".verdict"),/Starting files match/);
 await click("step",2);await fit();
 for(const [i,key,h,ab] of [[0,381,164,265],[1,382,133,257],[2,361,90,224],[3,363,73,218]]){
   await p.locator('[data-s2="'+i+'"]').click();
   assert((await txt(".s2record")).includes("League ID "+key));
   const practice=await txt(".practiceLine");
   assert(practice.includes("DK "+key+" started"));
   assert(practice.includes(({381:87,382:0,361:42,363:0})[key]+" pitches."));
   assert(practice.includes("13–10"));
   assert.deepEqual((await p.locator(".s2numbers b").allTextContents()).slice(0,2),[String(h),String(ab)]);
   await fit();
 }
 assert.equal(await p.locator(".trial tbody tr").count(),5);
 assert.match(await txt(".trial"),/29–1/);
 assert.match(await txt(".trial"),/126 stat lines/);
 await p.locator('[data-game="1"]').click();
 assert.match(await txt(".rematch"),/Harbor 8–13 Summit/);
 assert.equal(await p.locator(".rematch tbody tr").count(),5);
 assert.deepEqual(await p.locator(".rematch tbody tr").filter({hasText:"Cedar"}).locator("td").allTextContents(),["Harbor · 7","3 / 4","1","2","34"]);
 assert.deepEqual(await p.locator(".rematch tbody tr").filter({hasText:"Beacon"}).locator("td").allTextContents(),["Summit · 4","5 / 5","0","2","0"]);
 await fit();
 await p.locator('[data-game="0"]').click();
 assert.match(await txt(".rematch"),/Summit 29–1 Harbor/);
 await p.locator(".walkoff summary").click();
 assert.match(await txt(".walkoff"),/14–14/);
 assert.match(await txt(".finish"),/15/);
 await fit();
 await click("star");assert.match(await txt(".guard"),/Export blocked/);
 await click("star");await click("step",0);await pick("Aspen");await click("trade");
 await click("step",1);await click("reset");assert.match(await txt(".bio"),/Cedar/);
 for(const n of ["Aspen","Juniper","Beacon","Jetty"]){await pick(n);await click("bench");await click("step",2);await click("step",0);await click("return");}
 await click("reset");
 assert.deepEqual(errors,[]);
 console.log(width,"OK");await p.close();
}
}finally{await browser.close()}
