// Placeholder. The branch feature/next-game replaces this file.
import {gamesToPlay} from "./joined-league.mjs";

/** @returns a DOM element */
export function nextGame({tag,group},league) {
  const [game]=gamesToPlay(league.season,league.clubId);
  const other=game && league.season.clubs.find(c=>c.id===(game.away===league.clubId ? game.home : game.away));
  return group("sd-detail",tag("h3","Your next game"),tag("p",game ? game.round+" against "+other.name+"." : "No game is scheduled for you right now."));
}
