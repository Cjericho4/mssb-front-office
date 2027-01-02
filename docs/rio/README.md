# Front Office and Project Rio: where we stand

Started 26 December 2026. This folder is for the people who build Project Rio, Stream Helper and Front Office. It answers three questions:

| Question | Document |
|---|---|
| What do we need from the Rio developers, so that Front Office works as expected? | [NEEDS.md](NEEDS.md) |
| How can we help, and with what exactly? | [HELP.md](HELP.md) |
| What was tested, where, and what was not? | [TESTED.md](TESTED.md) |

How the parts work:

| Part | Document |
|---|---|
| Roster files: writing them, reading them back, the extra keys, the uniforms folder, Quick Match | [rio-rosters.md](../../tools/clonemaker/app/docs/rio-rosters.md) |
| The whole of Front Office: data, IDs, a game from draft to standings | [README of the repository](../../README.md) |
| The fixes and prototypes, one page each | [fixes](fixes/README.md) |
| Labels for batter, pitcher and runners on stream | [stock-overlay.md](../../tools/clonemaker/app/docs/stock-overlay.md) |

**How to read the claims.** *Official Rio* means the released 2.3.0. *Private build* means 2.3.0 with our changes, playing over a direct connection without the public service. *Prototype* means it works in a private build and nobody outside has reviewed it. If something is not in TESTED.md, treat it as untested.

## The short version

**Works today with official Rio 2.3.0**
- A season with draft, trades, schedule, results and totals per drafted player.
- A game with set lineups through Fast Reset, with a different look for each copy of a character.
- Reading Rio's reports and giving each stat line to the right drafted player.

**Does not work today, and why**
- **Player stats of a Fast Reset game on Rio Web.** Rio marks the game `Loaded from HUD: 1`. The server then records the result and skips the player stats. A match started from rosters has to be a new game.
- **Chemistry stars in Fast Reset.** There is a small patch, tested offline. See [HELP.md](HELP.md).
- **Superstars in Fast Reset, on 2.3.0.** Rio fixed this in 2.3.1. We read the fix in the code of 2.3.2 and have not tested it in a game.
- **Telling three DKs apart in Rio's own files.** Rio knows the roster spot, but nothing connects that spot to a drafted player outside Front Office.

**What the plan for Rio changes.** With saved rosters, fast setup and a player ID, Front Office no longer needs a starting HUD file, a texture pack for every matchup, or its own link between roster spot and player. It becomes what it should be: the season book that writes rosters and reads results.
