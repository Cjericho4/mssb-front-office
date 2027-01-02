// Placeholder. The branch feature/setup-check replaces this file.
/** @returns a DOM element */
export function setupCheck({tag,group},league) {
  const {version}=league.manifest.rio;
  return group("sd-detail",tag("h3","Before you play"),tag("p",version ?
    "This league plays with Rio "+version+"." : "Ask your organizer which version of Rio the league uses."));
}
