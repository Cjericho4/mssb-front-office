#!/usr/bin/env node
// Sends the public copy of a season backup to your league website.
import {readFile,stat,writeFile} from "node:fs/promises";
import {parseArgs} from "node:util";
import {publicSeason} from "./src/public-season.mjs";
import {checkSeason,publishFormat} from "./src/check.mjs";

const usage=`Publish a season:    node publish.mjs season.json --url https://your-site.example
Look at it first:    node publish.mjs season.json --save public.json
Delete a season:     node publish.mjs --delete SEASON-ID --url https://your-site.example

The key is read from the environment variable LEAGUE_PUBLISH_KEY.

  --url ADDRESS        your website
  --save FILE          only write the public copy to a new file, send nothing
  --rio-names          also show the players' Rio usernames (off)
  --rio-version TEXT   Rio version for new players, if no league game is confirmed yet
  --game-mode NUMBER   Rio game mode, if no league game is confirmed yet
  --allow-older        replace the website even if this copy looks older`;

const stop=message=>{ throw Object.assign(Error(message),{plain:true}); };

function siteAddress(text) {
  if (!text) stop("Add the address of your website with --url.");
  let url;
  try { url=new URL(text); } catch { stop("The address after --url is not complete. It starts with https://"); }
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if (url.protocol!=="https:" && !(local && url.protocol==="http:")) stop("Use an https:// address. Otherwise others could read your key.");
  return url;
}

async function call(site,path,options={}) {
  let response;
  try {
    // The key must not follow a redirect to another website.
    response=await fetch(new URL("/api/v1/seasons/"+path,site),{redirect:"error",...options});
  } catch (e) {
    stop("The website did not answer. Check the address and your connection. ("+(e.cause?.code ?? e.message)+")");
  }
  const body=await response.json().catch(()=>stop("This address is not a league website, or it is out of order (status "+response.status+")."));
  return {status:response.status,body};
}

const key=()=>process.env.LEAGUE_PUBLISH_KEY?.trim() || stop("Set the environment variable LEAGUE_PUBLISH_KEY to your publish key first.");
const auth=()=>({Authorization:"Bearer "+key()});

async function main() {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    url:{type:"string"},save:{type:"string"},delete:{type:"string"},help:{type:"boolean"},
    "rio-names":{type:"boolean"},"rio-version":{type:"string"},"game-mode":{type:"string"},"allow-older":{type:"boolean"}}});
  if (values.help || (!positionals.length && !values.delete)) return console.log(usage);

  if (values.delete) {
    const {status,body}=await call(siteAddress(values.url),encodeURIComponent(values.delete),{method:"DELETE",headers:auth()});
    if (status!==200) stop(body.error?.message ?? "The website refused.");
    return console.log("Deleted from the website. Your season in Front Office is unchanged.");
  }

  if (positionals.length!==1) stop("Choose one season backup.");
  const [file]=positionals;
  const book=await readFile(file,"utf8").then(JSON.parse).catch(e=>stop("Cannot read "+file+". "+e.message));
  const mode=values["game-mode"];
  if (mode!==undefined && !/^[1-9]\d{0,9}$/.test(mode)) stop("--game-mode takes a number.");
  const season=checkSeason(publicSeason(book,{rioNames:values["rio-names"],rioVersion:values["rio-version"],
    gameMode:mode===undefined ? undefined : Number(mode)}));
  const results=season.games.filter(g=>g.result).length;
  console.log(season.name+": "+season.clubs.length+" clubs, "+season.players.length+" players, "+results+" of "+season.games.length+
    " games played. Rio usernames are "+(values["rio-names"] ? "INCLUDED." : "left out."));

  if (values.save) {
    await writeFile(values.save,JSON.stringify(season,null,1),{flag:"wx"});
    return console.log("Saved "+values.save+". Nothing was sent.");
  }

  const site=siteAddress(values.url), headers=auth();
  const live=await call(site,season.id+"/manifest");
  if (![200,404].includes(live.status)) stop(live.body.error?.message ?? "The website refused.");
  const {status,body}=await call(site,season.id,{method:"PUT",headers:{...headers,"Content-Type":"application/json"},
    body:JSON.stringify({format:publishFormat,replaces:live.body.version ?? 0,savedAt:Math.floor((await stat(file)).mtimeMs),
      ...(values["allow-older"] ? {allowOlder:true} : {}),season})});
  if (status!==200 && status!==201) stop((body.error?.message ?? "The website refused.")+
    (body.error?.code==="older-copy" ? " If you are sure, add --allow-older." : ""));
  console.log("Published as version "+body.version+". "+new URL("/s/"+season.id,site));
}

main().catch(e=>{
  console.error(e.plain || e.constructor.name==="Refused" ? e.message : e.code?.startsWith("ERR_PARSE_ARGS") ? e.message+"\n\n"+usage :
    e.code==="EEXIST" ? "This file already exists. Choose a new name." : e.message);
  process.exitCode=1;
});
