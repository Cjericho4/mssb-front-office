// The Project Rio versions that Front Office supports, newest first. src/rio_version.rs has the same list.
// Rio's source shows one format for the HUD and the report from 2.3.0 to 2.3.2. 2.3.1 adds "Gecko Code Versions",
// "Code Hash" and "Game Hash" to the report. 2.3.2 adds "Away CPU Level" and "Home CPU Level" to both. Nothing here reads them.
// fastResetStars: Superstars keep their bonus after a Fast Reset. That is read in the code of 2.3.2, not tested in a game.
export const rioVersions=Object.freeze({
  "2.3.2":{fastResetStars:true},
  "2.3.1":{fastResetStars:false},
  "2.3.0":{fastResetStars:false}
});
export const defaultRio="2.3.2";

const name=value=>typeof value==="string" && /^[\w.+-]{1,24}$/.test(value) ? "Rio "+value : "an unknown Rio version";

export function checkSupportedRio(version) {
  if (typeof version!=="string" || !Object.hasOwn(rioVersions,version))
    throw Error("This lineup is for "+name(version)+". This Front Office supports Rio "+Object.keys(rioVersions).join(", ")+".");
}

/** The lineup decides the version. Every file of its game, from both players, must have the same one. */
export function checkRioVersion(lineup,doc,file) {
  checkSupportedRio(lineup.version);
  if (doc?.Version===lineup.version) return;
  throw Error("This matchup is for Rio "+lineup.version+", but the "+file+" is from "+name(doc?.Version)+
    ". Both players need Rio "+lineup.version+". One game cannot mix versions.");
}
