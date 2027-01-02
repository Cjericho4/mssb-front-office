// Copies the app's own rules (standings, totals, Rio roster file, character names) into src/app-rules.mjs.
// This folder must work alone, because the Cloudflare button copies only this folder. So the rules are
// copied by a tool and never by hand. Run "npm run sync-rules" after the rules change in the app.
import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

const app=fileURLToPath(new URL("../../clonemaker/app/ui/",import.meta.url));
const target=fileURLToPath(new URL("../src/app-rules.mjs",import.meta.url));
const source=`
export {standings,totals} from "./league-book.mjs";
export {seriesStandings} from "./season-series.mjs";
export {rioRoster} from "./season-rio.mjs";
export {stockCharacters as characters} from "./stock-hud.mjs";
export {positions,captainSlots} from "./rio-roster.mjs";
export {stadiums} from "./league-book.mjs";
`;
const head=`// Made by scripts/sync-rules.mjs from Front Office (tools/clonemaker/app/ui). Do not edit.
// It holds the app's own functions, so that the website and the app cannot disagree.
`;

export const hasApp=()=>existsSync(app+"league-book.mjs");
export const current=()=>readFileSync(target,"utf8");

export async function bundle() {
  const {outputFiles:[file]}=await build({stdin:{contents:source,resolveDir:app,loader:"js"},
    bundle:true,write:false,format:"esm",treeShaking:true,charset:"utf8",legalComments:"none"});
  return head+file.text;
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  if (!hasApp()) throw Error("This only works inside the Front Office repository.");
  writeFileSync(target,await bundle());
  console.log("Wrote src/app-rules.mjs.");
}
