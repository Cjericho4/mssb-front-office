// A league website without a server: the real pages of tools/league-host for its made-up example season.
import {readFileSync} from "node:fs";
import {buildPage} from "../../../league-host/src/pages.mjs";
import {publicSeason} from "../../../league-host/src/public-season.mjs";

const host=new URL("../../../league-host/",import.meta.url);
export const siteUrl="https://sample-league.example";
export const exampleSeason=()=>publicSeason(JSON.parse(readFileSync(new URL("example/season.json",host),"utf8")));

export function leagueSite(...seasons) {
  // The newest first, as on the website.
  const shown=seasons.map(season=>({season,version:1,publishedAt:"2027-01-01T20:00:00.000Z"}));
  const site={
    asked:[],
    down:null,   // text: nothing can be reached
    change:null, // (page,doc) => doc: what a broken or hostile website sends
    shown,
    publish(season) {
      const entry=shown.find(s=>s.season.id===season.id);
      if (!entry) return void shown.unshift({season,version:1,publishedAt:"2027-01-02T20:00:00.000Z"});
      Object.assign(entry,{season,version:entry.version+1,publishedAt:new Date(Date.parse(entry.publishedAt)+60000).toISOString()});
    },
    remove(id) { shown.splice(shown.findIndex(s=>s.season.id===id),1); },
    /** The same answers as the command read_league_site. */
    async read({page,etag}) {
      site.asked.push(page.kind);
      if (site.down) throw site.down;
      const send=(doc,tag)=>{
        const sent=site.change ? site.change(page,structuredClone(doc)) : doc;
        return {status:"new",body:typeof sent==="string" ? sent : JSON.stringify(sent),etag:tag};
      };
      if (page.kind==="seasons") return send({format:"mssb-league-api-v1",
        seasons:shown.map(s=>({id:s.season.id,name:s.season.name,version:s.version,publishedAt:s.publishedAt}))},null);
      const entry=shown.find(s=>s.season.id===page.season);
      const path={season:"",manifest:"manifest",club:"clubs/"+page.club,roster:"rosters/"+page.club+".json"}[page.kind];
      const body=entry && buildPage(entry.season,path);
      if (!body) return {status:"missing"};
      const tag="\"v"+entry.version+"\"";
      if (etag===tag) return {status:"same"};
      if (page.kind==="roster") return send(body,tag);
      return send({format:page.kind==="manifest" ? "mssb-league-manifest-v1" : "mssb-league-api-v1",
        season:{id:entry.season.id,name:entry.season.name},version:entry.version,publishedAt:entry.publishedAt,...body},tag);
    }
  };
  return site;
}

/** Two clubs exchange the players in these batting spots, as Front Office publishes it. */
export function swapPlayers(season,[a,i],[b,j]) {
  const next=structuredClone(season), [one,two]=[a,b].map(id=>next.clubs.find(c=>c.id===id));
  const first=one.lineup[i].player, second=two.lineup[j].player;
  one.lineup[i].player=second;
  two.lineup[j].player=first;
  next.trades.push([{player:first,from:a,to:b},{player:second,from:b,to:a}]);
  return next;
}

/** A store in memory with the rules of the one in the app. */
export function memoryStore() {
  const rows=new Map();
  let stamp=0;
  return {
    rows,
    all:async()=>structuredClone([...rows.values()]),
    get:async id=>structuredClone(rows.get(id)),
    remove:async id=>void rows.delete(id),
    async put(league,revision) {
      if ((rows.get(league.id)?.revision ?? null)!==revision) return false;
      rows.set(league.id,structuredClone({...league,revision:"r"+(++stamp)}));
      return true;
    }
  };
}
