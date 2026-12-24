import test from "node:test";
import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {newId} from "../ui/league.mjs";
import {inspectPng,validateProfile,profileKey,readSelection,restoreProfile,resolveStockArt} from "../ui/season-art.mjs";

function chunk(type,data) {
  const bytes = Buffer.alloc(data.length+12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type,4);
  data.copy(bytes,8);
  let crc = -1;
  for (const b of bytes.subarray(4,-4)) {
    crc ^= b;
    for (let i=0;i<8;i++) crc = (crc>>>1) ^ (crc&1 ? 0xedb88320 : 0);
  }
  bytes.writeUInt32BE(~crc>>>0,bytes.length-4);
  return bytes;
}

function png(w=1,h=1,animated=false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h,4);
  header[8] = 8;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),
    animated ? chunk("acTL",Buffer.alloc(8)) : Buffer.alloc(0),
    chunk("IDAT",deflateSync(Buffer.alloc((w+1)*h))),chunk("IEND",Buffer.alloc(0))]).toString("base64");
}

const key = "t03_1x1.png";
const image = png();
const decode = async()=>{};
const input = (name,data=image)=>new File([Buffer.from(data,"base64")],name);

test("accepts original names and proportional scale factors",()=>{
  for (const scale of [1,2,4,8,16]) {
    const info = inspectPng("t02_8x4.png",png(8*scale,4*scale));
    assert.equal(info.scale,scale);
    assert.equal(info.index,2);
  }
});

test("rejects ambiguous templates, damaged data and unsupported images",()=>{
  for (const name of ["../"+key,"t03_1x1.PNG","t3_1x1.png","t003_1x1.png","t256_1x1.png",
    "t00_0x4.png","t03_01x1.png","file.png","C:\\temp\\"+key])
    assert.throws(()=>inspectPng(name,image));
  const broken = Buffer.from(image,"base64");
  broken[45] ^= 1;
  for (const data of [broken.toString("base64"),image.slice(0,-8),image+"AA==",png(3,3),png(2,1),png(1,1,true),"bad!",""])
    assert.throws(()=>inspectPng(key,data));
  assert.throws(()=>inspectPng("t03_512x1.png",png(8192,16)),/4096/);
});

test("file batch validates before replacing, retains omitted PNGs and reports decode errors",async()=>{
  const saved = {"t04_1x1.png":image,[key]:image};
  const next = await readSelection([input(key,png(2,2))],saved,decode);
  assert.deepEqual(next,{...saved,[key]:png(2,2)});
  await assert.rejects(readSelection([input(key),input(key)],saved,decode),/one copy/);
  await assert.rejects(readSelection([input(key),input("bad.png")],saved,decode),/original|exported/);
  await assert.rejects(readSelection([input(key)],saved,async()=>{throw Error("decode failed");}),/decode failed/);
  await assert.rejects(validateProfile({[key]:image,"t03_2x2.png":png(2,2)},decode),/same texture/);
  await assert.rejects(readSelection([{name:key,size:16*1024*1024+1}],saved,decode),/MiB/);
  assert.equal(saved[key],image);
});

test("private restore checks the precise owner, layer, character and every image",async()=>{
  const id = newId();
  const k = profileKey("player",id,2);
  const backup = {format:"mssb-stock-art-v1",key:k,textures:{[key]:image}};
  assert.deepEqual(await restoreProfile(backup,k,decode),backup.textures);
  for (const other of [profileKey("player",newId(),2),profileKey("home",id,2),profileKey("player",id,3)])
    await assert.rejects(restoreProfile(backup,other,decode));
  await assert.rejects(restoreProfile({...backup,textures:{[key]:"oops"}},k,decode));
  assert.throws(()=>profileKey("shared","../tmp",2));
  assert.throws(()=>profileKey("home",id,54));
});

function fixture() {
  const team = ()=>({teamId:newId(),players:Array.from({length:9},()=>({playerId:newId(),sourceCharId:2}))});
  const lineup = {away:team(),home:team()};
  const book = {teams:[lineup.away,lineup.home].map(t=>({league:{teamId:t.teamId},
    rows:t.players.map(p=>({playerId:p.playerId,source:2}))}))};
  return {book,lineup};
}

test("all 18 entries exist without season data or local artwork",()=>{
  const {lineup} = fixture();
  const resolved = resolveStockArt(lineup,null,new Map());
  assert.equal(Object.keys(resolved).length,18);
  for (const value of Object.values(resolved)) assert.deepEqual(value,{kit:{},individual:{}});
  lineup.home.players[1] = lineup.away.players[1];
  assert.throws(()=>resolveStockArt(lineup,null,new Map()),/more than once/);
});

test("kit layering is side-specific, individual PNGs follow trades and no bytes enter metadata",()=>{
  const {book,lineup} = fixture();
  const {away,home} = lineup;
  const id = away.players[2].playerId;
  const extra = "t04_1x1.png";
  book.teams[0].uniforms = [
    {kit:"shared",source:2,textures:{[key]:image,[extra]:image}},
    {kit:"away",source:2,textures:{[key]:png(2,2)}}
  ];
  book.teams[0].rows[2].textures = {[extra]:image,[key]:image};
  const profiles = new Map();
  const get = ()=>resolveStockArt(lineup,book,profiles);
  assert.equal(get()[id].kit[key],png(2,2));
  profiles.set(profileKey("shared",away.teamId,2),{[key]:png(4,4)});
  profiles.set(profileKey("home",away.teamId,2),{[key]:image});
  assert.equal(get()[id].kit[key],png(4,4));
  profiles.set(profileKey("away",away.teamId,2),{[key]:png(8,8)});
  profiles.set(profileKey("player",id,2),{[key]:png(16,16)});
  const snapshot = JSON.stringify({lineup,book});
  const out = get();
  assert.deepEqual(out[id],{kit:{[key]:png(8,8),[extra]:image},individual:{[key]:png(16,16),[extra]:image}});
  assert.deepEqual(out[away.players[3].playerId].individual,{});
  assert.equal(JSON.stringify({lineup,book}),snapshot);
  assert.equal(JSON.stringify(lineup).includes(image),false);
  [away.players[2],home.players[1]] = [home.players[1],away.players[2]];
  assert.deepEqual(get()[id].kit,{});
  assert.equal(resolveStockArt(lineup,null,profiles)[id].individual[key],png(16,16));
  home.players[1].sourceCharId = 3;
  assert.deepEqual(get()[id].individual,{});
});

import {makeLineup,sampleSeason} from "../ui/season-match.mjs";
import {readDesigns,shareDesigns} from "../ui/season-share.mjs";

function wearable() {
  const book=sampleSeason();
  const {lineup}=makeLineup(book,book.games[0],{tagSetId:-1,rehearsal:true,agreed:false,mercy:false,starSkills:true,
    stadium:"DK Jungle",away:{player:"Summit",port:0,logo:32},home:{player:"Harbor",port:1,logo:0}});
  const first=lineup.away.players[0].playerId,second=lineup.away.players[2].playerId;
  const profiles=new Map([
    [profileKey("shared",lineup.away.teamId,2,"overlay"),{[key]:image}],
    [profileKey("player",second,2,"overlay"),{[key]:png(4,4)}]
  ]);
  return {lineup,first,second,profiles,art:resolveStockArt(lineup,book,profiles),
    pack:{packSha256:"b".repeat(64),hudSha256:"a".repeat(64),folder:"/private/unshared",warnings:["private"]}};
}

test("a single exchange file restores original overlays without source folders, replaced art or ISO",async()=>{
  const {lineup,first,second,art,pack}=wearable();
  assert.equal(art[first].kitOverlay[key],image);
  assert.equal(art[first].playerOverlay,undefined);
  assert.equal(art[second].playerOverlay[key],png(4,4));
  const doc=shareDesigns(lineup,pack,art,true);
  assert.equal(Object.keys(doc.designs).length,3);
  assert.ok(!JSON.stringify(doc).includes("private"));
  const read=await readDesigns(JSON.parse(JSON.stringify(doc)),decode);
  assert.deepEqual(read.art,art);
  assert.deepEqual(read.matchup.lineup,lineup);
  assert.equal((await readDesigns(doc.matchup)).art,null);
});

test("reject permission gaps, private replacements and unknown layers or players",async()=>{
  const {lineup,first,second,art,pack}=wearable();
  assert.throws(()=>shareDesigns(lineup,pack,art,false));
  assert.throws(()=>shareDesigns(lineup,pack,resolveStockArt(lineup,null,new Map()),true));
  for (const key of ["kit","individual"]) {
    const withReplacement=structuredClone(art);
    withReplacement[first][key]={["t00_1x1.png"]:image};
    assert.throws(()=>shareDesigns(lineup,pack,withReplacement,true),/private replacements/);
  }
  for (const change of [d=>d.designs[second].kit={img:image},d=>d.designs["other"]=d.designs[first],
    d=>d.designs[second].playerOverlay[key]="invalid",d=>d.designs[second].playerOverlay={"../outside":image}]) {
    const doc=structuredClone(shareDesigns(lineup,pack,art,true));
    change(doc);
    await assert.rejects(readDesigns(doc,decode));
  }
});

test("normal menu overlay sharing preserves only the lineup and pack fingerprints",async()=>{
  const {lineup,art,pack}=wearable();
  lineup.startMethod="menu";
  lineup.away.players[0].captain=false;
  lineup.away.players[4].captain=true;
  assert.throws(()=>shareDesigns(lineup,pack,art,true),/fingerprints/);
  const menu={lineupSha256:"1".repeat(64),packSha256:pack.packSha256};
  const doc=shareDesigns(lineup,menu,art,true);
  const restored=await readDesigns(JSON.parse(JSON.stringify(doc)),decode);
  assert.deepEqual(restored.matchup,{format:"mssb-stock-matchup-v1",lineup,...menu});
  assert.deepEqual(restored.art,art);
  delete doc.matchup.lineup.startMethod;
  await assert.rejects(readDesigns(doc,decode),/fingerprints/);
});

test("near and distant slots can share an index and round-trip in each layer",async()=>{
  const far="far_t03_2x2.png";
  const pair={[key]:image,[far]:png(2,2)};
  assert.deepEqual(await readSelection([input(key),input(far,pair[far])],{},decode),pair);
  assert.equal(inspectPng(far,pair[far]).far,true);
  for(const name of ["far_"+far,"FAR_"+key,"../far_"+key,"far_t3_2x2.png","far_t256_2x2.png"])
    assert.throws(()=>inspectPng(name,image));
  assert.throws(()=>inspectPng(far,png(3,2)));
  await assert.rejects(validateProfile({...pair,["far_"+key]:image},decode),/same texture/);
  const {lineup,first,pack}=wearable();
  const keys=["replacement","overlay"].flatMap(layer=>[
    profileKey("shared",lineup.away.teamId,2,layer),profileKey("player",first,2,layer)]);
  for(const owner of keys){
    const saved={format:"mssb-stock-art-v1",key:owner,textures:pair};
    assert.deepEqual(await restoreProfile(saved,owner,decode),pair);
  }
  const profiles=new Map(keys.map(owner=>[owner,pair]));
  const privateArt=resolveStockArt(lineup,null,profiles);
  for(const name of ["kit","individual","kitOverlay","playerOverlay"]) assert.deepEqual(privateArt[first][name],pair);
  assert.throws(()=>shareDesigns(lineup,pack,privateArt,true),/private replacements/);
  for(const owner of keys.slice(0,2)) profiles.delete(owner);
  const art=resolveStockArt(lineup,null,profiles);
  const doc=shareDesigns(lineup,pack,art,true);
  assert.deepEqual((await readDesigns(JSON.parse(JSON.stringify(doc)),decode)).art,art);
  profiles.set(keys[3],{["far_"+key]:image});
  assert.throws(()=>resolveStockArt(lineup,null,profiles),/Conflicting dimensions/);
});
