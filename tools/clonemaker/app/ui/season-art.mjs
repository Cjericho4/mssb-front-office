import {uuid,newId} from "./league.mjs";
import {stockCharacters} from "./stock-results.mjs";

const MiB = 1024 * 1024;
const format = "mssb-stock-art-v1";
const scopes = ["shared","home","away","player"];
const entries = obj => Object.entries(obj).sort(([a],[b]) => a.localeCompare(b));
const record = v => v && typeof v === "object" && !Array.isArray(v);
function check(ok,message) {
  if (!ok) throw Error(message);
}

export function profileKey(scope,id,source,layer="replacement") {
  check(scopes.includes(scope) && typeof id === "string" && uuid.test(id) &&
    Number.isInteger(source) && stockCharacters[source], "Check the artwork owner and character.");
  check(["replacement","overlay"].includes(layer),"Choose a valid artwork layer.");
  return (layer==="overlay" ? "overlay:" : "")+[scope,id,source].join(":");
}

function template(name) {
  const far = name.startsWith("far_");
  const m = /^t(\d{2,3})_([1-9]\d{0,3})x([1-9]\d{0,3})\.png$/.exec(far ? name.slice(4) : name);
  check(m && +m[1] < 256 && m[1] === String(+m[1]).padStart(2,"0") && +m[2]<=1024 && +m[3]<=1024,
    "Keep the exported PNG name, such as t03_64x64.png or far_t08_128x128.png.");
  return {index:+m[1],width:+m[2],height:+m[3],far,slot:(far ? "far:" : "near:")+m[1]};
}

const crcTable = Uint32Array.from({length:256},(_,i)=>{
  for (let bit=0;bit<8;bit++) i = (i>>>1) ^ (i&1 ? 0xedb88320 : 0);
  return i;
});

export function inspectPng(name,data) {
  const original = template(name);
  check(typeof data === "string" && data.length <= 4*Math.ceil(16*MiB/3) &&
    data.length%4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(data), name+" needs a PNG up to 16 MiB.");
  const bytes = atob(data);
  const u32 = i => ((bytes.charCodeAt(i)*256+bytes.charCodeAt(i+1))*256+bytes.charCodeAt(i+2))*256+bytes.charCodeAt(i+3);
  const error = "Choose a complete static PNG for "+name+".";
  check(bytes.length<=16*MiB && bytes.startsWith("\x89PNG\r\n\x1a\n") &&
    u32(8)===13 && bytes.slice(12,16)==="IHDR",error);
  const width = u32(16), height = u32(20), scale = width / original.width;
  check([1,2,4,8,16].includes(scale) && height === original.height*scale,
    name+" needs the original dimensions or the same 2×, 4×, 8× or 16× scale on both axes.");
  check(width<=4096 && height<=4096,name+" exceeds 4096 pixels per side.");
  let image = false, end = false;
  for (let i=8;i<bytes.length;) {
    const type = bytes.slice(i+4,i+8);
    const size = u32(i);
    const start = i+4;
    i += size+12;
    check(i<=bytes.length && !["acTL","fcTL","fdAT"].includes(type),error);
    let crc = -1;
    for (let k=start;k<i-4;k++) crc = (crc>>>8) ^ crcTable[(crc ^ bytes.charCodeAt(k)) & 255];
    check((~crc>>>0)===u32(i-4),error);
    if (type==="IDAT" && size) image = true;
    if (type==="IEND") {
      check(size===0 && i===bytes.length,error);
      end = true;
    }
  }
  check(image && end,error);
  return {width,height,scale,bytes:bytes.length,index:original.index,far:original.far,slot:original.slot};
}

async function decodeImage(name,data,info) {
  const img = new Image();
  img.src = "data:image/png;base64,"+data;
  await img.decode().catch(()=>{ throw Error("Cannot decode "+name+"."); });
  check(img.naturalWidth===info.width && img.naturalHeight===info.height,"Check the dimensions of "+name+".");
}

export async function validateProfile(textures,decode=decodeImage) {
  check(record(textures),"Choose a texture collection.");
  const seen = new Set();
  let total = 0;
  for (const [name,data] of entries(textures)) {
    const info = inspectPng(name,data);
    check(!seen.has(info.slot),"Two filenames target the same texture. Check "+name+".");
    seen.add(info.slot);
    total += info.bytes;
    check(total<=64*MiB,"Keep each artwork selection within 64 MiB.");
    await decode(name,data,info);
  }
  return textures;
}

export async function readSelection(files,existing,decode=decodeImage) {
  const textures = {...existing};
  const batch = new Set();
  let total = 0;
  for (const file of files) {
    template(file.name);
    check(!batch.has(file.name),"Select only one copy of "+file.name+".");
    batch.add(file.name);
    total += file.size;
    check(file.size<=16*MiB && total<=64*MiB,"Choose up to 16 MiB per PNG and 64 MiB in total.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i=0;i<bytes.length;i+=32768) binary += String.fromCharCode(...bytes.subarray(i,i+32768));
    textures[file.name] = btoa(binary);
  }
  return validateProfile(textures,decode);
}

function keys(side,teamId,p) {
  return [profileKey("shared",teamId,p.sourceCharId),profileKey(side,teamId,p.sourceCharId),
    profileKey("player",p.playerId,p.sourceCharId)];
}

function assignments(lineup) {
  const ids = new Set(), rows = [];
  for (const side of ["away","home"]) {
    const team = lineup?.[side];
    check(Array.isArray(team?.players) && team.players.length===9,"Choose nine players on each side.");
    for (const p of team.players) {
      check(!ids.has(p.playerId),"A player appears more than once.");
      ids.add(p.playerId);
      rows.push({p,teamId:team.teamId,side,keys:keys(side,team.teamId,p)});
    }
  }
  return rows;
}

function roster(book,team) {
  const bench = book?.reserves?.[team.league.teamId];
  return bench ? [...team.rows,bench] : team.rows;
}

function playerArt({p,side,keys:[shared,specific,personal]},team,row,profiles) {
  const kitFor = kit => team?.uniforms?.find(u=>u.source===p.sourceCharId && u.kit===kit)?.textures;
  const kit = {...kitFor("shared"),...kitFor(side),...profiles.get(shared),...profiles.get(specific)};
  const individual = {...row?.textures,...profiles.get(personal)};
  const kitOverlay = {...profiles.get("overlay:"+shared),...profiles.get("overlay:"+specific)};
  const playerOverlay = profiles.get("overlay:"+personal) ?? {};
  const merged = {...kit,...individual,...kitOverlay,...playerOverlay};
  const slots = new Set();
  for (const name of Object.keys(merged)) {
    const {slot} = template(name);
    check(!slots.has(slot),"Conflicting dimensions for "+name+". Check the kit and player art.");
    slots.add(slot);
  }
  const bytes = [kit,individual,kitOverlay,playerOverlay].flatMap(Object.values).reduce((n,v)=>
    n+v.length/4*3-(v.endsWith("==") ? 2 : Number(v.endsWith("="))),0);
  check(bytes<=64*MiB,"Keep the club and player artwork together within 64 MiB for "+p.displayName+".");
  return {kit,individual,...(Object.keys(kitOverlay).length ? {kitOverlay} : {}),
    ...(Object.keys(playerOverlay).length ? {playerOverlay} : {})};
}

export function resolveStockArt(lineup,book,profiles) {
  const clubs = book?.teams ?? [];
  const rows = clubs.flatMap(team=>roster(book,team));
  const result = {};
  for (const entry of assignments(lineup)) {
    const {p,teamId} = entry;
    result[p.playerId] = playerArt(entry,clubs.find(t=>t.league.teamId===teamId),
      rows.find(r=>r.playerId===p.playerId && r.source===p.sourceCharId),profiles);
  }
  check(JSON.stringify(result).length<=128*MiB,"Artwork exceeds 128 MiB. Reduce the PNG scale before building.");
  return result;
}

function clubRows(book,team,side) {
  const teamId = team.league.teamId;
  return roster(book,team).filter(r=>r.source!=null).map(row=>{
    const p = {playerId:row.playerId,sourceCharId:row.source,displayName:row.label || stockCharacters[row.source]};
    return {row,p,side,keys:keys(side,teamId,p)};
  });
}

// The art of one club on one side, reserve included. It does not need a scheduled game.
export function clubArt(book,team,side,profiles) {
  return Object.fromEntries(clubRows(book,team,side).map(r=>[r.p.playerId,playerArt(r,team,r.row,profiles)]));
}

async function openLibrary() {
  const options = await window.__TAURI__.core.invoke("launch_options");
  const dbName = "MSSB Stock Art" + (options?.selftest ? " QA "+options.dir : "");
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open(dbName,1);
    request.onupgradeneeded = ()=>request.result.createObjectStore("profiles");
    request.onerror = ()=>reject(request.error);
    request.onsuccess = ()=>resolve(request.result);
  });
}

async function transaction(mode,run) {
  const db = await openLibrary();
  try {
    return await new Promise((resolve,reject)=>{
      const tx = db.transaction("profiles",mode);
      tx.onabort = ()=>reject(tx.error || Error("Artwork changed. Reload before saving."));
      tx.oncomplete = ()=>resolve();
      run(tx.objectStore("profiles"),tx);
    });
  } finally { db.close(); }
}

async function readProfiles(wanted) {
  const out = new Map();
  await transaction("readonly",store=>{
    for (const key of new Set(wanted)) {
      const req = store.get(key);
      req.onsuccess = ()=>out.set(key,req.result ?? {textures:{},revision:null});
    }
  });
  return out;
}

async function writeProfile(key,textures,revision) {
  await transaction("readwrite",(store,tx)=>{
    const req = store.get(key);
    req.onsuccess = ()=>{
      if ((req.result?.revision ?? null)!==revision) return tx.abort();
      if (Object.keys(textures).length) store.put({textures,revision:newId()},key);
      else store.delete(key);
    };
  });
}

async function profilesFor(rows) {
  const profiles = await readProfiles(rows.flatMap(r=>[...r.keys,...r.keys.map(k=>"overlay:"+k)]));
  return new Map([...profiles].map(([key,r])=>[key,r.textures]));
}

export async function loadStockArt(lineup,book) {
  return resolveStockArt(lineup,book,await profilesFor(assignments(lineup)));
}

export const loadClubArt = (book,team) =>
  profilesFor(["home","away"].flatMap(side=>clubRows(book,team,side)));

export async function restoreProfile(doc,key,decode=decodeImage) {
  check(doc?.format===format && doc.key===key && record(doc.textures) && Object.keys(doc.textures).length,
    "Select the original owner, character and uniform for this private backup.");
  return validateProfile(doc.textures,decode);
}

function choices(book,lineup) {
  if (!lineup) return (book?.teams ?? []).map(t=>({
    id:t.league.teamId,name:t.league.displayName,rows:roster(book,t).filter(r=>r.source!==null)
  })).filter(t=>t.rows.length);
  assignments(lineup);
  return ["away","home"].map(side=>{
    const t = lineup[side];
    return {id:t.teamId,name:t.displayName || t.player,rows:t.players.map(p=>({
      source:p.sourceCharId,playerId:p.playerId,number:p.number,label:p.displayName
    }))};
  });
}

export function drawArt({book,lineup,chosen,tag,group,field,picker,button,player,act,message,page,invoke}) {
  const teams = choices(book,lineup);
  page.append(tag("h2","Club uniforms and player artwork"));
  if (!teams.length) {
    page.append(tag("p","Add a club with a player or open a matchup first."));
    return;
  }
  const team = picker(teams.map(t=>[t.id,t.name]),teams.find(t=>t.id===chosen)?.id ?? teams[0].id);
  const scope = picker([["shared","Club · both sides"],["home","Club · home"],["away","Club · away"],["player","Individual player"]],"shared");
  const target = picker([]);
  const layer = picker([["overlay","Original overlay"],["replacement","Private replacement"]]);
  const hint = tag("p");
  const describe=()=>{
    hint.textContent=layer.value==="overlay" ?
      "Paint your own design on a transparent layer. Export only that layer. Club designs go on first, then personal details. This lets a traded player wear the receiving club’s uniform." :
      "Replace the entire texture on this device. A personal replacement overrides the matching club file. Use the overlay option to combine a uniform and a number. Keep disc-derived art private.";
  };
  const controls = group("lm-actions",field("Club",team),field("Apply to",scope),field("Character or player",target),field("Layer",layer));
  const view = group("sa-view");
  const root = group("sa-root",controls,hint,
    tag("p","Export templates and check the list of pairs. Use t… for close-ups and far_t… for distant views. Add both files to the same layer when a pair is required. Keep their original names."),
    tag("small","Use static PNGs at 1×, 2×, 4×, 8× or 16× scale, up to 4096 pixels per side. Allow 16 MiB per PNG and 64 MiB per combined club and player set. The build checks each name against the disc. Club art stays with the club. Player art follows trades. The local library stays out of Matchup.json and season backups."),view);
  page.append(root);
  let generation = 0;
  function selectTarget() {
    const rows = teams.find(t=>t.id===team.value).rows;
    target.replaceChildren();
    if (scope.value==="player") {
      for (const r of rows) target.add(new Option(player(r)+" · "+stockCharacters[r.source],r.playerId));
    } else {
      for (const source of new Set(rows.map(r=>r.source))) target.add(new Option(stockCharacters[source],String(source)));
    }
    refresh();
  }
  function refresh() {
    const ticket = ++generation;
    const current = ()=>ticket===generation && page.contains(root);
    const row = teams.find(t=>t.id===team.value).rows.find(r=>r.playerId===target.value);
    const source = row ? row.source : Number(target.value);
    describe();
    const key = profileKey(scope.value,row ? row.playerId : team.value,source,layer.value);
    view.replaceChildren(tag("p","Loading local artwork…"));
    readProfiles([key]).then(profiles=>{
      if (!current()) return;
      const {textures,revision} = profiles.get(key);
      const list = group("sa-grid");
      const counter = tag("h3");
      const actions = group("lm-actions");
      const draft = group("sa-draft");
      const saved = Object.keys(textures).length;
      counter.textContent = saved+" saved PNG"+(saved===1 ? "" : "s");
      view.replaceChildren(actions,counter,list,draft);
      function gallery(images,host,remove) {
        for (const [name,data] of entries(images)) {
          const img = tag("img");
          img.alt = name;
          img.loading = "lazy";
          img.src = "data:image/png;base64,"+data;
          const {width,height,scale,far} = inspectPng(name,data);
          const card = group("sa-card",img,tag("strong",name),tag("small",(far ? "Distant" : "Close-up")+" · "+width+" × "+height+" · "+scale+"×"));
          if (remove) card.append(button("Remove",()=>{
            const next = {...textures};
            delete next[name];
            preview(next,"Remove "+name+" from the local library?");
          }));
          host.append(card);
        }
      }
      function lockDraft(locked) {
        for (const control of [team,scope,target,layer,...actions.querySelectorAll("button"),...list.querySelectorAll("button")])
          control.disabled = locked;
      }
      function preview(next,title) {
        if (!current()) return;
        const changes = group("sa-grid");
        gallery(Object.fromEntries(entries(next).filter(([k,v])=>v!==textures[k])),changes,false);
        const save = button("Save changes",async()=>{
          if (!current()) throw Error("Choose the artwork again.");
          await writeProfile(key,next,revision);
          if (current()) {
            lockDraft(false);
            refresh();
            message("Saved the local artwork selection.");
          }
        },"lm-primary");
        lockDraft(true);
        draft.replaceChildren(tag("h3",title),group("lm-actions",save,button("Cancel",()=>{
          draft.replaceChildren();
          lockDraft(false);
        })),changes);
        draft.scrollIntoView({block:"nearest"});
      }
      function fileButton(label,accept,multiple,load) {
        const input = tag("input");
        input.type = "file";
        input.hidden = true;
        input.accept = accept;
        input.multiple = multiple;
        input.onchange = ()=>act(async()=>{
          const files = [...input.files];
          input.value = "";
          if (!files.length || !current()) return;
          draft.replaceChildren();
          const next = await load(files);
          if (!current()) return;
          const changed = Object.keys(next).filter(n=>textures[n] && textures[n]!==next[n]).length;
          const added = Object.keys(next).filter(n=>!textures[n]).length;
          const removed = Object.keys(textures).filter(n=>!next[n]).length;
          if (!changed && !added && !removed) return message("These PNGs are already saved.");
          preview(next,"Add "+added+" · Replace "+changed+" · Remove "+removed);
        });
        return group("lm-file",button(label,()=>input.click()),input);
      }
      actions.append(button("Export templates…",async()=>{
        const path = await invoke("stock_templates",{character:source});
        if (current() && path) message("Templates saved to "+path);
      }),fileButton("Add PNGs…",".png,image/png",true,files=>readSelection(files,textures)),
      fileButton("Restore private backup…",".json,application/json",false,async([file])=>{
        check(file.size<=128*MiB,"Choose a private artwork backup up to 128 MiB.");
        return restoreProfile(JSON.parse(await file.text()),key);
      }));
      if (saved) {
        actions.append(button("Back up this selection…",async()=>{
          const json = JSON.stringify({format,key,textures});
          const path = await invoke("save_stock_art",{json});
          if (path && current()) message("Private artwork backup saved. Keep it local.");
        }),button("Clear selection",()=>preview({},"Remove all "+saved+" PNGs from this selection?")));
      } else list.append(tag("p","No local PNGs for this selection. The build uses any matching season artwork, then the stock originals."));
      gallery(textures,list,true);
      view.append(tag("small","A private local backup contains this selection only. Keep it on your computer. Restore replaces this selection after you review and save."));
    }).catch(e=>{
      if (current()) view.replaceChildren(tag("p",e.message,"lm-error"),button("Reload",refresh));
    });
  }
  team.onchange = scope.onchange = selectTarget;
  target.onchange = layer.onchange = refresh;
  selectTarget();
}
