import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {nextOpponent,organizerText,setupLines,summary} from "../ui/setup-check.mjs";
import {publicSeason} from "../../../league-host/src/public-season.mjs";
import {buildPage} from "../../../league-host/src/pages.mjs";

// The made-up league of the league website, with the website's own answers.
const season=publicSeason(JSON.parse(readFileSync(new URL("../../../league-host/example/season.json",import.meta.url),"utf8")));
const clubId=season.games.find(g=>!g.result).away;
const league=(change=()=>{})=>{
  const l={id:season.id,site:"https://league.example",clubId,manifest:buildPage(season,"manifest"),season:buildPage(season,""),
    rosters:{},stale:false};
  for (const id of [clubId,nextOpponent(l)]) l.rosters[id]=buildPage(season,"rosters/"+id+".json");
  l.manifest.rio={version:"2.3.2",tag_set_id:41};
  change(l);
  return l;
};
const home="/home/somebody/.project-rio";
const seen=(more={},inside={})=>({folder:"found",path:home,places:[],disc:{state:"original",name:"My game.iso"},...more,
  inside:more.inside===null ? null : {lastGame:{state:"found",version:"2.3.2"},rostersFolder:true,rosters:["same","same"],oldCode:false,oldPack:false,...inside}});
const at=(l,s,id)=>setupLines(l,s).find(x=>x.id===id);
const nothing={folder:"none",path:null,places:[],inside:null,disc:{state:"none",name:null}};

test("everything fine",()=>{
  const lines=setupLines(league(),seen());
  assert.deepEqual(lines.map(l=>[l.id,l.state]),[["folder","ready"],["version","ready"],["disc","ready"],["roster","ready"],
    ["opponent","ready"],["old","ready"],["mode","look"]]);
  assert.deepEqual(summary(lines),["You're ready to play","Only you can check this: Game Mode."]);
  assert.match(at(league(),seen(),"mode").text.join(" "),/Game Mode 41\..*“Quick Match Allowed”/);
});

test("a new player gets one thing after the other",()=>{
  const lines=setupLines(league(),nothing);
  assert.deepEqual(lines.map(l=>[l.id,l.state]),[["folder","todo"],["version","look"],["disc","todo"],["roster","todo"],["mode","look"]]);
  assert.deepEqual(summary(lines),["3 things to do before you play","Next: Rio's folder, your game disc and your roster in Rio."]);
  assert.match(lines[0].text.join(" "),/File, then Open User Folder/);
  const suggested=at(league(),{...nothing,places:[home]},"folder");
  assert.deepEqual(suggested.actions,[["place","Use this folder",home],["folder","Choose another folder…"]]);
  assert.match(at(league(),{...nothing,folder:"gone"},"folder").text[0],/not there any more/);
  // Rio is installed, and no game was played yet. That is not a fault, and not a green tick for the version.
  const first=setupLines(league(),seen({},{lastGame:{state:"none",version:null}}));
  assert.equal(first[1].state,"look");
  assert.deepEqual(summary(first),["You're ready to play","Only you can check this: Rio's version and Game Mode."]);
});

test("Rio's version",()=>{
  const state=(version,inside={},wanted="2.3.2")=>at(league(l=>{l.manifest.rio.version=wanted;}),
    seen({},{lastGame:{state:"found",version},...inside}),"version").state;
  assert.equal(state("2.3.2"),"ready");
  // Only 2.3.2 makes the Rosters folder, so this player has updated since the last game.
  assert.equal(state("2.3.0"),"unsure");
  assert.equal(state("2.3.0",{rostersFolder:false}),"todo");
  assert.equal(state("2.3.2",{rostersFolder:false}),"todo");
  assert.equal(state("2.4.0"),"todo");
  assert.equal(state("2.3.2",{lastGame:{state:"unread",version:null}}),"unsure");
  assert.equal(state("2.3.1",{rostersFolder:false},"2.3.1"),"ready");
  assert.equal(state("2.3.2",{},"2.3.1"),"todo");
  // No version named, a version this app does not know, and nonsense from the website
  assert.equal(state("2.3.2",{},null),"ready");
  assert.equal(state("2.9.0",{},"2.9.0"),"unsure");
  for (const bad of ["<b>",{},7,"constructor","x".repeat(99)]) {
    const line=at(league(l=>{l.manifest.rio.version=bad;}),seen(),"version");
    assert.equal(line.state,bad==="constructor" ? "unsure" : "ready");
  }
});

test("the disc",()=>{
  const state=disc=>at(league(),seen({disc:{state:disc,name:"My game.iso"}}),"disc");
  assert.deepEqual(["original","changed","region","other","gone","none","packed","unread","unchecked","something new"].map(s=>state(s).state),
    ["ready","todo","todo","todo","todo","todo","unsure","unsure","unsure","unsure"]);
  assert.match(state("changed").text.join(" "),/Rio 2\.3\.1 and later do not start a league game/);
  assert.equal(summary(setupLines(league(),seen({disc:{state:"packed",name:"a.rvz"}})))[0],"Almost ready");
});

test("the rosters",()=>{
  const both=(own,other)=>setupLines(league(),seen({},{rosters:[own,other]})).filter(l=>["roster","opponent"].includes(l.id)).map(l=>l.state);
  assert.deepEqual(both("same","same"),["ready","ready"]);
  // Online, both players bring their own roster.
  for (const other of ["missing","different","both","unread","incomplete",undefined]) assert.deepEqual(both("same",other),["ready","note"]);
  for (const own of ["missing","different","both"]) assert.deepEqual(both(own,"same"),["todo","ready"]);
  for (const own of ["unread","incomplete",undefined]) assert.deepEqual(both(own,"same"),["unsure","ready"]);
  const stale=league(l=>{l.stale=true;});
  assert.match(at(stale,seen(),"roster").text.join(" "),/as of your last update/);
  assert.match(at(stale,seen({},{rosters:["missing","same"]}),"roster").text.join(" "),/did not answer/);
  // Season over, or only the own roster is known
  const over=league(l=>{l.season.games=l.season.games.map(g=>({...g,result:{}}));});
  assert.equal(nextOpponent(over),null);
  assert.equal(at(over,seen({},{rosters:["same"]}),"opponent"),undefined);
});

test("old codes and packs",()=>{
  const line=(oldCode,oldPack)=>at(league(),seen({},{oldCode,oldPack}),"old");
  assert.equal(line(false,false).state,"ready");
  // Rio does not use them in a game with a Game Mode, so they never keep anybody from playing.
  assert.match(line(true,true).text.join(" "),/a texture code and a League texture pack are still .* does not stop .* Mods .* Textures /);
  for (const on of [[true,false],[false,true],[true,true],[null,null]]) assert.equal(line(...on).state,"note");
  assert.ok(!/Textures in/.test(line(true,false).text.join(" ")));
  assert.equal(summary(setupLines(league(),seen({},{oldCode:true,oldPack:true})))[0],"You're ready to play");
});

test("files that are only in the cloud",()=>{
  const cloud=inside=>setupLines(league(),seen({},{onlyInCloud:true,...inside})).filter(l=>/OneDrive/.test(l.text.join(" "))).map(l=>[l.id,l.state]);
  assert.deepEqual(cloud({rosters:["unread","unread"]}),[["roster","unsure"]]);
  assert.deepEqual(cloud({lastGame:{state:"unread",version:null}}),[["version","unsure"]]);
  assert.deepEqual(cloud({}),[]);
});

test("a ready line is one short text",()=>{
  for (const l of [...setupLines(league(),seen()),...setupLines(league(l=>{l.stale=true;}),seen())].filter(l=>l.state==="ready")) {
    assert.equal(l.text.length,1,l.id);
    assert.ok(l.text[0].length<90,l.text[0]);
  }
});

test("nonsense from the website stays harmless",()=>{
  for (const bad of [{},{manifest:null,season:null,rosters:null},{manifest:{rio:[],clubs:{}},season:{games:{}},rosters:[]},
    {clubId:"__proto__",manifest:{rio:{tag_set_id:"41"},clubs:[null,{id:"__proto__",name:7}]},season:{games:[null,{away:"__proto__",home:"toString"}]},rosters:{}}]) {
    const lines=setupLines({id:"x",clubId:"y",...bad},seen({},{rosters:["incomplete"]}));
    assert.equal(lines.find(l=>l.id==="roster").state,"unsure");
    assert.match(lines.at(-1).text[0],/does not name the Game Mode/);
  }
  const named=league(l=>{l.manifest.clubs.find(c=>c.id===clubId).name="Owls\n@everyone\u202e"+"x".repeat(200);});
  const text=at(named,seen(),"roster").text[0];
  assert.ok(!/[\n\u202e]/.test(text) && text.length<110);
});

test("the text for the organizer has nothing private",()=>{
  const secret="Secret Person";
  const private_=league(l=>{for (const c of l.manifest.clubs) c.name=secret;});
  const paths=["/home/"+secret+"/.project-rio","C:\\Users\\"+secret+"\\Project Rio"];
  const states=["none","gone","unchecked","original","changed","region","other","packed","unread"];
  const rosters=["same","different","both","missing","unread","incomplete"];
  const last=[["none",null],["unread",null],["found","2.3.0"],["found","2.3.2"],["found","9.9"]];
  for (let i=0;i<90;i++) {
    const path=paths[i%2], disc={state:states[i%9],name:secret+".iso"};
    const [state,version]=last[i%5];
    const s=i%10===9 ? {...nothing,folder:i%20===9 ? "gone" : "none",places:paths,disc} :
      seen({path,disc},{lastGame:{state,version},rosters:[rosters[i%6],rosters[(i+1)%6]],rostersFolder:i%4>0,oldCode:i%3===0,oldPack:i%5===0});
    const lines=setupLines(private_,s), text=organizerText(lines);
    assert.ok(!text.includes(secret) && !/[\\@]|\/home|Users|\.iso|https?:/.test(text),text);
    assert.equal(text.split("\n").length,lines.length+1);
    assert.ok(text.length<1500,"fits into one Discord message");
  }
  assert.equal(organizerText(setupLines(league(),seen({},{rosters:["missing","same"]}))),[
    "Front Office, setup check: One thing to do before you play",
    "- Rio's folder: Ready (found)",
    "- Rio's version: Ready (the last game was with Rio 2.3.2)",
    "- Your game disc: Ready (the original game)",
    "- Your roster in Rio: To do (not there)",
    "- Your next opponent's roster: Ready (current)",
    "- Old league textures: Ready (nothing turned on)",
    "- Game Mode: Check yourself (ID 41, chosen in the lobby)"].join("\n"));
});
