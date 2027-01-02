import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {after,before,beforeEach} from "node:test";
import {createTestHarness} from "wrangler";
import {publicSeason} from "../src/public-season.mjs";
import {publishFormat} from "../src/check.mjs";

export const root=fileURLToPath(new URL("..",import.meta.url));
export const key="a-test-key-that-is-long-enough";
export const example=()=>JSON.parse(readFileSync(root+"example/season.json","utf8"));
export const clone=x=>structuredClone(x);
export const parcel=(season,more={})=>({format:publishFormat,replaces:0,savedAt:1_790_000_000_000,season,...more});

/** Starts the real Worker with an empty local database for each test. */
export function site({vars={PUBLISH_KEY:key}}={}) {
  const server=createTestHarness({root,workers:[{configPath:"wrangler.jsonc",vars}]});
  before(()=>server.listen());
  after(()=>server.close());
  beforeEach(async()=>{
    await server.reset();
    await server.getWorker().applyD1Migrations("DB");
  });
  const get=async(path,headers={})=>{
    const r=await server.fetch("/api/v1/seasons"+path,{headers});
    const text=await r.text();
    return {status:r.status,headers:r.headers,text,body:text ? JSON.parse(text) : null};
  };
  const send=async(season,body,{method="PUT",token=key,headers={}}={})=>{
    const r=await server.fetch("/api/v1/seasons/"+season,{method,body:body===undefined || typeof body==="string" ? body : JSON.stringify(body),
      headers:{"Content-Type":"application/json",...(token===null ? {} : {Authorization:"Bearer "+token}),...headers}});
    return {status:r.status,body:await r.json(),headers:r.headers};
  };
  const put=(doc,options)=>send(doc.season.id,doc,options);
  const publishExample=async()=>{
    const season=publicSeason(example());
    const r=await put(parcel(season));
    if (r.status!==201) throw Error(JSON.stringify(r.body));
    return season;
  };
  return {server,get,send,put,publishExample,db:async()=>(await server.getWorker().getEnv()).DB};
}
