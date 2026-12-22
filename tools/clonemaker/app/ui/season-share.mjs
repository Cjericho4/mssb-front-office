import {checkMatchup,sides} from "./season-match.mjs";
import {checkPack} from "./stock-results.mjs";
import {validateProfile} from "./season-art.mjs";

const format="mssb-league-designs-v1";
const overlayKeys=["kitOverlay","playerOverlay"];
const record=x=>x && typeof x==="object" && !Array.isArray(x);
const nonempty=x=>record(x) && Object.keys(x).length>0;
const roster=l=>sides.flatMap(s=>l[s].players);
function check(ok,reason) {
  if (!ok) throw Error(reason);
}

export function shareDesigns(lineup,pack,art,permission) {
  check(permission===true,"Confirm the rights to the original overlay art before saving.");
  const key=checkPack(lineup,pack);
  const matchup=checkMatchup({format:"mssb-stock-matchup-v1",lineup,packSha256:pack.packSha256,[key]:pack[key]});
  const designs={};
  for (const {playerId} of roster(lineup)) {
    const entry=art[playerId];
    check(entry && !nonempty(entry.kit) && !nonempty(entry.individual),
      "This game uses private replacements. Send only Matchup.json. Use original overlays for a portable design file.");
    const layers={};
    for (const key of overlayKeys) if (nonempty(entry[key])) layers[key]=entry[key];
    if (nonempty(layers)) designs[playerId]=layers;
  }
  check(nonempty(designs),"This game has no original overlays. Use Matchup.json to share the lineup.");
  return {format,matchup,designs};
}

export async function readDesigns(doc,decode) {
  if (doc?.format!==format) return {matchup:checkMatchup(doc),art:null};
  check(nonempty(doc.designs) && Object.keys(doc).length===3,"Check the original design file.");
  const matchup=checkMatchup(doc.matchup);
  const art=Object.fromEntries(roster(matchup.lineup).map(p=>[p.playerId,{kit:{},individual:{}}]));
  for (const [playerId,layers] of Object.entries(doc.designs)) {
    check(Object.hasOwn(art,playerId) && nonempty(layers) && Object.keys(layers).every(key=>overlayKeys.includes(key)),
      "This design uses an unexpected player or artwork layer.");
    for (const [key,images] of Object.entries(layers)) {
      check(nonempty(images),"Choose a non-empty design.");
      art[playerId][key]=await validateProfile(images,decode);
    }
  }
  return {matchup,art};
}
