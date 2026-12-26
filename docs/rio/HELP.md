# How we can help

Each entry says in what state it is, how to test it, and what is missing. "In work" means that it cannot be tried yet. Nothing has been sent as a pull request. If something is useful, tell us in which form you want it: an issue, a small pull request, or only the notes.

| # | What | For | State |
|---|---|---|---|
| 1 | Superstars in Boot To Match | gecko | Patch, tested offline |
| 2 | Chemistry stars in Boot To Match (Q1) | gecko | Patch, tested offline |
| 3 | New match from rosters, player ID in the files | client | Prototype in work |
| 4 | Looks that follow a player | gecko and client | Prototype, tested online for one inning in two lineups |
| 5 | Fixes for Rio 2.3.0 | client | One branch per fix in work |
| 6 | Runner spots in Stream Helper | Stream Helper | One commit, tested with replayed games |
| 7 | Testing on three systems | all | Windows, macOS and Linux |
| 8 | Draft sheet to rosters (phase 1b) | leagues | Works in League Desk, from CSV |

## 1. Superstars in Boot To Match
Today the superstar setting goes to `stats.UnusedBytes[0]`, which nothing reads. The patch calls the game's own `transferStatsToInMemRoster` once per starred player, as Instant Randoms does. Five Superstars on two teams gave the same flags and the same 18 roster rows as a match from the menus. The payload keeps its layout. The template inside the client has to be refreshed.

**To test:** star two players on each team in a HUD file, boot it, and compare the bonuses with the same teams from the menus.

## 2. Chemistry stars in Boot To Match
This answers Q1: yes, the game can set them. The draft screen fills `chemWCaptain`, a function at `0x800670A0` turns it into `startingChemStars`, and `initializeGame` copies that to `TeamStars`. Boot To Match skips the first two steps. With the patch, two teams that get 5 and 2 stars in the menus get 5 and 2 when booted, instead of 0 and 0. Codes that change the chemistry table count too.

## 3. New match from rosters, and the player ID
In work: a client that starts a new match from two roster files (inning 1, 0-0, `Loaded from HUD: 0`, new Game ID, Superstars and chemistry stars) and copies `Player ID` into the HUD and the stat files. It has its own document when it is tested.

## 4. Looks that follow a player
**The idea:** a roster names a look for each player. One folder holds the pictures of each look, with the normal texture names. The client knows the final lineup, gives each of the 18 roster spots a marker, and finds the pictures by itself. One folder lasts a whole season, whatever the batting order, the port or the side.

**What exists:** VicklessFalcon's code from pull request 26 with an 18-spot table (94 lines instead of 79; with an empty table it behaves exactly as before), and a client that fills the table, checks the looks and matches the pictures.

**Why spots and not copies:** 144 of the 494 character textures belong to more than one character. The first DK and the first Toad of a team ask for the same file, so copy numbers cannot give them different looks.

**A detail for pull request 26 itself:** some models list one picture twice, and the marker is then added twice. With spot markers that makes two names collide. Adding it once per picture avoids it.

**The other way:** the client could note which roster spot each model's memory belongs to and let the texture cache use that. Then no game memory changes and no code is needed. It touches Dolphin's texture cache, so it is your call. We have only read the source for this.

## 5. Fixes for Rio 2.3.0
Each gets a branch with one commit on the official code and a document with problem, cause, change and tests:

| Problem | System | State of the fix |
|---|---|---|
| Rio crashes after a game is stopped (Vulkan) | Linux | In work |
| Rio crashes if the "stop the game?" question is open when the game ends | macOS | Written, unit tests only |
| The last batter is missing in the fielding counts of the final defense | All | Written, unit tests only |
| Game freezes with texture packs because unchanged textures are loaded again | Linux, seen online and offline | Written, unit tests only. Probably not needed on the new base |
| Superstars lost in a Fast Reset | All | Same bug as number 1, fixed in the client |

## 6. Runner spots in Stream Helper
One commit adds `runner1_roster_index` to `runner3_roster_index` beside the names. Existing layouts stay as they are. Tested with replayed games in both scoreboard orientations.

## 7. Testing on three systems
We can play a build on Windows, macOS and Linux against each other in private sessions, with scripted and with manual input, and compare the stat files of both sides event by event. For each test we write down the build, the systems, the number of tries and what was not covered. If you have a build that needs this, send it.

## 8. Draft sheet to rosters
League Desk reads a draft from CSV (club, ten players, hands, numbers, stadium) and writes one roster file per club. That is close to phase 1b. We can turn the same export into a script for the Google Sheet template.
