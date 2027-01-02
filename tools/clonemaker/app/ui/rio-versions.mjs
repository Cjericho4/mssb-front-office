// The Project Rio versions that Front Office supports, newest first. src/rio_version.rs has the same list.
// Rio's source shows one format for the HUD and the report from 2.3.0 to 2.3.2. 2.3.1 adds "Gecko Code Versions",
// "Code Hash" and "Game Hash" to the report. 2.3.2 adds "Away CPU Level" and "Home CPU Level" to both. Nothing here reads them.
// fastResetStars: Superstars keep their bonus after a Fast Reset. That is read in the code of 2.3.2, not tested in a game.
// quickMatch: this release starts a new game from two rosters.
export const rioVersions=Object.freeze({
  "2.3.2":{fastResetStars:true,quickMatch:true},
  "2.3.1":{fastResetStars:false,quickMatch:false},
  "2.3.0":{fastResetStars:false,quickMatch:false}
});
export const defaultRio="2.3.2";

const name=value=>typeof value==="string" && /^[\w.+-]{1,24}$/.test(value) ? "Rio "+value : "an unknown Rio version";

export function checkSupportedRio(version) {
  if (typeof version!=="string" || !Object.hasOwn(rioVersions,version))
    throw Error("This lineup is for "+name(version)+". This Front Office supports Rio "+Object.keys(rioVersions).join(", ")+".");
}

// Before Rio 2.3.2, a private test build started games from rosters. It called itself 2.3.0 and wrote player IDs.
export const isTestBuild=lineup=>lineup?.startMethod==="rosters" && lineup.version==="2.3.0";

export function checkStartVersion(lineup) {
  checkSupportedRio(lineup.version);
  if (lineup.startMethod!=="rosters" || rioVersions[lineup.version].quickMatch || isTestBuild(lineup)) return;
  throw Error("Quick Match needs Rio "+Object.keys(rioVersions).filter(v=>rioVersions[v].quickMatch).join(" or ")+
    ". This lineup is for "+name(lineup.version)+".");
}

/** The lineup decides the version. Every file of its game, from both players, must have the same one. */
export function checkRioVersion(lineup,doc,file) {
  checkSupportedRio(lineup.version);
  if (doc?.Version===lineup.version) return;
  throw Error("This matchup is for Rio "+lineup.version+", but the "+file+" is from "+name(doc?.Version)+
    ". Both players need Rio "+lineup.version+". One game cannot mix versions.");
}
