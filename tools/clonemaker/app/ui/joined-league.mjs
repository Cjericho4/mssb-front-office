// The leagues that this player joined. They are copies of a league's website and live in their own database,
// so they can never mix with the seasons that somebody runs in Front Office (league-store.mjs).
import {idPattern,notALeague,readAnswer,sameRoster} from "./league-answers.mjs";
import {leagueNews} from "./league-news.mjs";

const example="https://my-league.example.workers.dev";
const badLink="Paste the whole address of your league's website. It looks like "+example;
const busy="The league's website is being updated right now. Try again in a minute.";
const clubGone="Your club is not in this season any more. Ask your organizer.";
const seasonGone="This season is not on the website any more. Ask your organizer.";
const nextOpponents=3;

/**
 * Takes what people paste: an address from the browser, with or without https://, or a message that contains one.
 * @returns {site, season, club, player}. Only site is always there.
 */
export function parseLink(pasted) {
  const given=String(pasted).slice(0,4000);
  const found=(/(?:^|[\s<"'`(])(https?:\/\/[^\s<>"'`]+)/i.exec(given)?.[1] ?? given.trim().replace(/^[<"'`(]+/,"")).replace(/[.,;:!?)}>"'`…]+$/,"");
  let url;
  try { url=new URL(found.includes("://") ? found : "https://"+found); }
  catch { throw Error(badLink); }
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if (/\s/.test(found) || !["https:","http:"].includes(url.protocol) || url.username || url.password ||
      !(local || /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(url.hostname) || url.hostname.startsWith("["))) throw Error(badLink);
  // Plain http is only for a test website on this computer.
  if (!local) url.protocol="https:";
  else if (!found.includes("://")) url.protocol="http:";
  const path=url.pathname.replace(/\/+$/,"").toLowerCase(), id="("+idPattern+")";
  if (path==="" || path==="/index.html") return {site:url.origin};
  const page=new RegExp("^/s/"+id+"(?:/(club|player)/"+id+")?$").exec(path) ??
    new RegExp("^/api/v1/seasons(?:/(?:current|"+id+")(?:/(club|player|roster)s/"+id+"(?:\\.json)?|/manifest|/data)?)?$").exec(path);
  if (!page) throw Error("This page is not part of a league website. Copy the address of your club's page there.");
  const [,season,kind,key]=page;
  return {site:url.origin,...(season ? {season} : {}),...(key ? {[kind==="player" ? "player" : "club"]:key} : {})};
}

export const seasonLink=(site,season)=>site+"/s/"+season;

/** This club's games without a result: a series that has begun, then week by week. Leaves out playoff games that are not needed. */
export function gamesToPlay(season,clubId) {
  const wins=(g,club)=>season.games.filter(x=>x.seriesId===g.seriesId && x.result &&
    (x.away===club ? x.result.away>x.result.home : x.home===club && x.result.home>x.result.away)).length;
  const over=g=>g.playoff && [g.away,g.home].some(club=>wins(g,club)>g.of/2);
  const begun=new Set(season.games.filter(g=>g.seriesId && g.result && (g.away===clubId || g.home===clubId)).map(g=>g.seriesId));
  const week=g=>begun.has(g.seriesId) ? 0 : Number.isInteger(g.week) ? g.week : g.playoff ? 2000 : 1000;
  return season.games.filter(g=>!g.result && (g.away===clubId || g.home===clubId) && !over(g)).sort((a,b)=>week(a)-week(b));
}

class Changed extends Error {}

/**
 * @param read   ({site,page,etag}) => answer of the command read_league_site
 * @param store  see openStore()
 */
export function leagueShelf({read,store,now=Date.now}) {
  async function get(site,page,etag=null) {
    const answer=await read({site,page,etag});
    return answer.status==="new" ? {doc:readAnswer(page,answer.body),etag:answer.etag} : answer;
  }
  async function seasons(site) {
    const {doc}=await get(site,{kind:"seasons"});
    if (!doc) throw Error(notALeague);
    return doc.seasons;
  }
  // The website lists the newest season first.
  const newerThan=(list,id)=>list.findIndex(s=>s.id===id)>0 ? list[0] : null;

  async function lookUp(link) {
    const {site,season,club,player}=parseLink(link);
    const list=await seasons(site);
    if (!season && !list.length) throw Error("No season is on this website yet. Ask your organizer, and try again later.");
    const id=season ?? list[0].id;
    const {doc,etag}=await get(site,{kind:"season",season:id});
    if (!doc) throw Error(seasonGone);
    const wanted=club ?? doc.players.find(p=>p.id===player)?.club;
    return {id,site,season:doc,etag,newer:newerThan(list,id),clubId:doc.clubs.some(c=>c.id===wanted) ? wanted : null};
  }

  /** Reads the rest of the league. All of it must come from the same publish. */
  async function complete(site,season,clubId) {
    if (!season.clubs.some(c=>c.id===clubId)) throw Error(clubGone);
    const id=season.season.id;
    const opponents=new Set(gamesToPlay(season,clubId).map(g=>g.away===clubId ? g.home : g.away));
    const ids=[clubId,...[...opponents].slice(0,nextOpponents)];
    const need=async page=>{
      const {doc}=await get(site,page);
      if (!doc || doc.season && (doc.version!==season.version || doc.publishedAt!==season.publishedAt)) throw new Changed(busy);
      return doc;
    };
    const [manifest,...parts]=await Promise.all([need({kind:"manifest",season:id}),
      ...ids.map(club=>Promise.all([need({kind:"club",season:id,club}),need({kind:"roster",season:id,club})]))]);
    const clubs={},rosters={};
    parts.forEach(([page,roster],i)=>{
      if (!sameRoster(page,roster)) throw new Changed(busy);
      clubs[ids[i]]=page;
      rosters[ids[i]]=roster;
    });
    return {manifest,season,clubs,rosters};
  }
  const again=async work=>{
    try { return await work(); }
    catch (e) {
      if (!(e instanceof Changed)) throw e;
      return work();
    }
  };

  return {
    lookUp,
    list:async()=>(await store.all()).sort((a,b)=>a.joinedAt-b.joinedAt),

    async join(link,clubId) {
      const league=await again(async()=>{
        const {id,site,season,etag,newer}=await lookUp(link);
        return {id,site,clubId,...await complete(site,season,clubId),etag,newer};
      });
      const saved=await store.get(league.id);
      // Everybody can copy a season ID. Another website must not replace a league that is already here.
      if (saved && saved.site!==league.site)
        throw Error("You already joined this season at "+saved.site+". To use the new address, leave that league first.");
      const next={...league,fetchedAt:now(),stale:false,problem:null,news:null,joinedAt:saved?.joinedAt ?? now()};
      if (!await store.put(next,saved?.revision ?? null)) throw Error("This league just changed on your computer. Try again.");
      return store.get(league.id);
    },

    /** Never fails because of the website: then the saved copy stays, with stale and problem. */
    async refresh(id) {
      const saved=await store.get(id);
      if (!saved) return undefined;
      const {site,clubId}=saved, {revision,...old}=saved;
      let next;
      try {
        next=await again(async()=>{
          const [list,answer]=await Promise.all([seasons(site),get(site,{kind:"season",season:id},saved.etag)]);
          if (answer.status==="missing") throw Error(seasonGone);
          const league={...old,newer:newerThan(list,id),fetchedAt:now(),stale:false,problem:null};
          if (answer.status==="same") return league;
          Object.assign(league,await complete(site,answer.doc,clubId),{etag:answer.etag});
          const lines=leagueNews(old,league);
          return lines.length ? {...league,news:{since:old.fetchedAt,lines}} : league;
        });
      } catch (e) {
        next={...old,stale:true,problem:e?.message || String(e)};
      }
      // If the player left the league or chose another club in the meantime, that counts.
      await store.put(next,revision);
      return store.get(id);
    },

    leave:id=>store.remove(id)
  };
}

/** put() saves only if nobody saved in the meantime. revision is the one that was read before, or null for a new league. */
async function openStore(invoke) {
  const options=await invoke("launch_options");
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open("MSSB Joined leagues"+(options?.selftest ? " QA "+options.dir : ""),1);
    request.onupgradeneeded=()=>request.result.createObjectStore("leagues");
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const run=(mode,work)=>new Promise((resolve,reject)=>{
    const tx=db.transaction("leagues",mode);
    let result;
    work(tx.objectStore("leagues"),value=>{result=value;});
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error || Error("Your computer has no room left to save the league."));
  });
  return {
    all:()=>run("readonly",(s,done)=>{ s.getAll().onsuccess=e=>done(e.target.result); }),
    get:id=>run("readonly",(s,done)=>{ s.get(id).onsuccess=e=>done(e.target.result); }),
    remove:id=>run("readwrite",s=>{ s.delete(id); }),
    put:(league,revision)=>run("readwrite",(s,done)=>{
      s.get(league.id).onsuccess=e=>{
        const fits=(e.target.result?.revision ?? null)===revision;
        if (fits) s.put({...league,revision:crypto.randomUUID()},league.id);
        done(fits);
      };
    })
  };
}

let shelf;
function open() {
  const {invoke}=window.__TAURI__.core;
  shelf ??= openStore(invoke).then(store=>leagueShelf({store,read:question=>invoke("read_league_site",question)}))
    .catch(e=>{ shelf=undefined; throw e; });
  return shelf;
}

/** What a link leads to, before joining: {id, site, season, newer, clubId}. clubId is null if the link names no club. */
export const lookUpLeague=async link=>(await open()).lookUp(link);
/** All saved leagues. Works without internet. */
export const listLeagues=async()=>(await open()).list();
export const joinLeague=async(link,clubId)=>(await open()).join(link,clubId);
export const refreshLeague=async id=>(await open()).refresh(id);
export const leaveLeague=async id=>(await open()).leave(id);
