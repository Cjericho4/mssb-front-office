// Says in plain words what is new for one club between two copies of its league.
import {positions} from "./rio-roster.mjs";

const many=(n,one,more)=>n+" "+(n===1 ? one : more);
const and=names=>names.length<2 ? names.join() : names.slice(0,-1).join(", ")+" and "+names.at(-1);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const byId=rows=>new Map(rows.map(r=>[r.id,r]));

function people(page) {
  return byId([...page.lineup,page.bench].filter(Boolean));
}

/** The trades that are in the second list and not in the first. A trade has no ID. */
function newTrades(before,after) {
  const known=before.map(t=>JSON.stringify(t));
  return after.filter(t=>{
    const i=known.indexOf(JSON.stringify(t));
    if (i>=0) known.splice(i,1);
    return i<0;
  });
}

function rosterNews(old,now,clubId) {
  const lines=[], clubs=byId(now.season.clubs), name=id=>clubs.get(id).name;
  const a=old.clubs[clubId], b=now.clubs[clubId], before=people(a), after=people(b);
  const moves=newTrades(old.season.trades,now.season.trades).flat();
  const came=[...after.values()].filter(p=>!before.has(p.id)), left=[...before.values()].filter(p=>!after.has(p.id));
  for (const [list,way,plain] of [[came,"to","joined your club."],[left,"from","left your club."]]) {
    const groups=new Map();
    for (const p of list) {
      const move=(way==="to" ? moves.findLast(m=>m.player===p.id && m.to===clubId) : moves.find(m=>m.player===p.id && m.from===clubId));
      const other=move ? name(way==="to" ? move.from : move.to) : null;
      groups.set(other,[...groups.get(other) ?? [],p.name]);
    }
    for (const [other,names] of groups) lines.push(other===null ? and(names)+" "+plain :
      "Trade: "+and(names)+(way==="to" ? " came from " : " went to ")+other+".");
  }

  const stay=page=>page.lineup.filter(p=>p && before.has(p.id) && after.has(p.id));
  const order=page=>stay(page).map(p=>p.id);
  const starters=new Set(order(a)), both=stay(b).filter(p=>starters.has(p.id));
  const sits=b.bench && starters.has(b.bench.id) ? b.bench.name : null, starts=stay(b).filter(p=>!starters.has(p.id)).map(p=>p.name);
  if (starts.length) lines.push(and(starts)+(starts.length===1 ? " is" : " are")+" in the lineup now.");
  if (sits) lines.push(sits+" is on the bench now.");
  const common=new Set(both.map(p=>p.id)), only=page=>order(page).filter(id=>common.has(id));
  if (!same(only(a),only(b))) lines.push("New batting order: "+b.lineup.filter(Boolean).map(p=>p.name).join(", ")+".");
  const spots=new Map(a.lineup.filter(Boolean).map(p=>[p.id,p.fieldingPos]));
  const moved=both.filter(p=>spots.get(p.id)!==p.fieldingPos);
  if (moved.length) lines.push("New positions: "+and(moved.map(p=>p.name+" plays "+positions[p.fieldingPos]))+".");
  for (const [key,one,more] of [["captain","Your captain is now ","Your captains are now "],["superstar","Your Superstar is now ","Your Superstars are now "]]) {
    const marked=page=>page.lineup.filter(p=>p?.[key]);
    const names=marked(b).map(p=>p.name);
    if (same(marked(a).map(p=>p.id).sort(),marked(b).map(p=>p.id).sort())) continue;
    lines.push(names.length ? (names.length===1 ? one : more)+and(names)+"." : key==="captain" ? "Your lineup has no captain now." : "Your lineup has no Superstar now.");
  }
  for (const [id,p] of after) {
    const was=before.get(id);
    if (!was) continue;
    if (was.name!==p.name) lines.push(was.name+" is called "+p.name+" now.");
    if (was.number!==p.number) lines.push(p.name+(p.number ? " has number "+p.number+" now." : " has no number now."));
    const side=h=>h===0 ? "right" : "left";
    if (was.battingHand!==p.battingHand) lines.push(p.name+" bats "+side(p.battingHand)+" now.");
    if (was.fieldingHand!==p.fieldingHand) lines.push(p.name+" throws "+side(p.fieldingHand)+" now.");
  }
  return lines;
}

function gameNews(old,now,clubId) {
  const lines=[], clubs=byId(now.season.clubs), before=byId(old.season.games), mine=g=>g.away===clubId || g.home===clubId;
  const other=g=>clubs.get(g.away===clubId ? g.home : g.away)?.name ?? "another club";
  const score=g=>{
    const [us,them]=g.away===clubId ? [g.result.away,g.result.home] : [g.result.home,g.result.away];
    return {us,them,text:us+"–"+them};
  };
  const place=g=>g.home===clubId ? "at home" : "away";
  let added=0;
  for (const g of now.season.games.filter(mine)) {
    const was=before.get(g.id), where=g.round+" against "+other(g);
    if (!was && !g.result) added++;
    if (g.result && !was?.result) {
      const s=score(g);
      lines.push("You "+(s.us>s.them ? "won" : s.us<s.them ? "lost" : "tied")+" "+s.text+": "+where+".");
    } else if (g.result && !same(score(g),score(was))) lines.push("The result was corrected to "+score(g).text+": "+where+".");
    else if (!g.result && was?.result) lines.push("The result was taken back: "+where+".");
    if (!was || g.result) continue;
    if (was.round!==g.round || was.week!==g.week) lines.push("Game moved: "+was.round+" against "+other(g)+" is now "+g.round+".");
    if (mine(was) && other(was)!==other(g)) lines.push("New opponent in "+g.round+": "+other(g)+".");
    else if (place(was)!==place(g)) lines.push("You now play "+place(g)+": "+where+".");
    if (was.host!==g.host && g.host) lines.push((g.host===clubId ? "You host" : other(g)+" hosts")+" the lobby now: "+where+".");
  }
  if (added) lines.push(many(added,"new game","new games")+" on your schedule.");
  const left=new Set(now.season.games.filter(mine).map(g=>g.id)), gone=old.season.games.filter(g=>mine(g) && !left.has(g.id));
  if (gone.length) lines.push(gone.length>3 ? gone.length+" games are no longer on your schedule." :
    "No longer on your schedule: "+and(gone.map(g=>g.round+" against "+other(g)))+".");
  return lines;
}

/** @returns sentences, the most important ones first. Empty if nothing changed for this club. */
export function leagueNews(old,now) {
  const id=now.clubId, own=league=>league.season.clubs.find(c=>c.id===id), was=own(old), is=own(now), lines=[];
  const settings=league=>league.season.rio;
  if (settings(now).version && settings(old).version!==settings(now).version)
    lines.push("The league now plays with Rio "+settings(now).version+".");
  if (settings(now).tag_set_id && settings(old).tag_set_id!==settings(now).tag_set_id)
    lines.push("The league now uses game mode "+settings(now).tag_set_id+" in Rio.");
  lines.push(...rosterNews(old,now,id));
  if (was.name!==is.name) lines.push("Your club is now called "+is.name+".");
  if (!same(was.stadium,is.stadium)) lines.push(is.stadium?.name ? "Your stadium is now "+is.stadium.name+"." : "Your stadium is now chosen for each game.");
  lines.push(...gameNews(old,now,id));
  return lines;
}
