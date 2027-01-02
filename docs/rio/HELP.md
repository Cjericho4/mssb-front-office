# How we can help

Each entry says in what state it is, how to test it, and what is missing. "In work" means that it cannot be tried yet. Nothing has been sent as a pull request. If something is useful, tell us in which form you want it: an issue, a small pull request, or only the notes.

| # | What | For | State |
|---|---|---|---|
| 1 | Superstars in Boot To Match | gecko | Already solved in Rio 2.3.1 |
| 2 | Chemistry stars in Boot To Match (Q1) | gecko | Patch, tested offline |
| 3 | New match from rosters, player ID in the files | client | Prototype. A nine-inning NetPlay game between a Mac and a Linux computer is complete |
| 4 | Looks that follow a player | gecko and client | Prototype, tested online between Mac and Linux: two lineups, four innings |
| 5 | Nine fixes for Rio 2.3.0 | client | One branch per fix, in our public fork |
| 6 | Runner spots, the pitcher after a swap, and "Final" at the end | Stream Helper | Three branches with one commit each in our public fork, all their tests pass |
| 7 | Testing on three systems | all | Windows, macOS and Linux |
| 8 | Draft sheet to rosters (phase 1b) | leagues | Works in Front Office, from CSV |
| 9 | Two improvements for the roster window | client, `roster-manager` | One commit each in our public fork, tested on Linux without a display |

## 1. Superstars in Boot To Match
Rio solved this itself in 2.3.1, in the same way as our patch. In 2.3.0 the superstar setting goes to `stats.UnusedBytes[0]`, which nothing reads. The patch calls the game's own `transferStatsToInMemRoster` once per starred player, as Instant Randoms does. Five Superstars on two teams gave the same flags and the same 18 roster rows as a match from the menus. The payload keeps its layout. The template inside the client has to be refreshed.

**To test:** star two players on each team in a HUD file, boot it, and compare the bonuses with the same teams from the menus.

## 2. Chemistry stars in Boot To Match
This answers Q1: yes, the game can set them. The draft screen fills `chemWCaptain`, a function at `0x800670A0` turns it into `startingChemStars`, and `initializeGame` copies that to `TeamStars`. Boot To Match skips the first two steps. With the patch, two teams that get 5 and 2 stars in the menus get 5 and 2 when booted, instead of 0 and 0. Codes that change the chemistry table count too.

## 3. New match from rosters, and the player ID
Pages with all details: [new-match](fixes/new-match.md) and [player-id](fixes/player-id.md).

A private client starts a new match from two roster files, without the menus: inning 1, 0-0, `Loaded from HUD: 0`, a new Game ID, Superstars with their bonus and chemistry stars. It copies `Player ID` into the HUD and the stat files.

**What was shown, offline on Linux:**
- The same teams once through the menus of the unmodified client and once from rosters: at the first pitch all 18 roster rows, the lineup, the fielders and the pitchers were equal byte for byte, and so were captains, logos and team stars (5 and 2).
- One complete one-inning game with a pitcher swap: every ID stayed with its player, in all files.
- A crash in the middle and a resume: marked as resumed, IDs kept.
- The public server function `process_game` (`33f1566`), run locally with an empty database, took the finished game: 18 player rows. It ignores the ID.
- A normal game without rosters writes the same files as before.

- NetPlay between two Rio programs on one Linux computer, without a picture: two finished one-inning games with the same values in all stat and HUD files of both sides. A different or missing match is refused, and the chat on both sides names what differs. After a killed program and a Fast Reset, order, positions and IDs were right on both sides.
- **Nine innings between a Mac and a Linux computer**, 1-0, played by the tester: the same values in both reports, 178 plays, all 18 IDs right in all 356 live updates of each side.
- Two league games between two programs on one computer, with a swap in the field and a new pitcher: 12-6 after nine innings, and 20-8 ended by the mercy rule. Same values in both stat files, and Front Office links all 18 lines to the right people. Recorded as practice games.
- With a picture, offline: five looks on the right players in two matches, and normal characters in the menu match after them.

**What it leaves to the lobby:** menu bans, automatic Superstars, assist settings, drop spots, the level of the CPU. It refuses Toy Field and the night version of Mario Stadium, because it cannot start them.

**Front Office is ready for these games.** It has a third way to start a game, *Quick Match*, beside Fast Reset and the menus: no pack, no disc and no texture code, and one fingerprint for the lineup ([steps](../../tools/clonemaker/app/docs/rio-rosters.md#play-a-game-with-quick-match)). If Rio writes player IDs, it checks all 18 at the start and at the end of a game. The released 2.3.2 writes none. Front Office then goes by the batting order, and [one exchange of two copies](../../tools/clonemaker/app/docs/rio-rosters.md#copies-of-a-character) cannot be noticed.

## 4. Looks that follow a player
Page with all details: [player-looks](fixes/player-looks.md).

**The idea:** a roster names a look for each player. One folder holds the pictures of each look, with the normal texture names. The client knows the final lineup, gives each of the 18 roster spots a marker, and finds the pictures by itself. One folder lasts a whole season, whatever the batting order, the port or the side.

**What exists:** VicklessFalcon's code from pull request 26 with an 18-spot table (94 lines instead of 79; with an empty table it behaves exactly as before), and a client that fills the table, checks the looks and matches the pictures.

**Why spots and not copies:** 144 of the 494 character textures belong to more than one character. The first DK and the first Toad of a team ask for the same file, so copy numbers cannot give them different looks.

**A detail for pull request 26 itself:** some models list one picture twice, and the marker is then added twice. With spot markers that makes two names collide. Adding it once per picture avoids it.

**The other way:** the client could note which roster spot each model's memory belongs to and let the texture cache use that. Then no game memory changes and no code is needed. It touches Dolphin's texture cache, so it is your call. We have only read the source for this.

## 5. Fixes for Rio 2.3.0
Nine branches in our public fork, each with one commit on the official `master` 7e5b6a54, so any of them can become a pull request alone. Official 2.3.0 has all nine faults. Each has a page with problem, cause, change, how to test it, what was tested and what was not: [fixes](fixes/README.md).

| Problem | System | How sure is the fix |
|---|---|---|
| [Rio crashes after a game is stopped](fixes/linux-stop-crash.md) (Vulkan) | Linux, NVIDIA | 4 crashes in 40 stops before, 0 in 100 after. In NetPlay 0 in 10 |
| [Rio closes itself if the "stop?" question is open when the game ends](fixes/mac-stop-question-crash.md) | macOS | 8 of 16 window cases failed before, none after, in the same test on Linux and on a Mac. Not yet with the full program on a Mac |
| [The last batter is missing in the fielders' counts](fixes/last-batter-fielding.md) | All | New tests fail without it. No complete game yet |
| [The live file shows the old positions right after a swap](fixes/hud-positions-after-swap.md) | All | 3 of 3 swaps wrong before, none after, offline. In NetPlay all four swaps right on both sides, two programs on one computer. Its tests fail without it |
| [Superstars are lost in a Fast Reset](fixes/fast-reset-superstars.md). Already solved in 2.3.1 | All | All 18 roster rows equal to the menu, offline |
| [The game freezes with custom textures](fixes/texture-monitor-freeze.md) | Seen on Linux | Tests only |
| [Unchanged textures are loaded again and again](fixes/unchanged-textures-reload.md) | All | Test fails without it |
| [A baseball mod with its own name gets the golf lobby](fixes/lobby-game-id.md) | All | Seen before, gone after. The lobby of the normal game is the same, pixel for pixel |
| [False "already inserted" message, deleted textures stay active](fixes/texture-packs-searched-twice.md) | All | Seen before, gone after |

The stop crash is also in Dolphin's current `master` and in the 2612 branch, by reading.

## 6. Runner spots in Stream Helper
One commit adds `runner1_roster_index` to `runner3_roster_index` beside the names. Existing layouts stay as they are, and no layout uses the new fields yet. Tested with replayed frames in both scoreboard orientations. Page: [runner-roster-slots](fixes/runner-roster-slots.md).

A second branch, `fix/pitcher-after-swap`, shows the right pitcher in the first update after a swap. Rio 2.3.0 names two different pitchers there, and Stream Helper takes the wrong one. In a recorded game of 138 updates only the two after a pitching change are different, and both are right now. After several swaps in one pause, the old pitcher's new place can be wrong for that one pitch. Page: [pitcher-after-swap](fixes/pitcher-after-swap.md).

A third branch, `fix/final-score-after-walkoff`, keeps "Final" on the board. Rio writes the last live file and the report within 4 milliseconds. If Stream Helper reads the live file second, the board goes back to the last inning, and after a tie the whole game goes back to live. Before: 6 of 18 walk-offs and 10 of 15 ties lost it. After: none of 42. The score itself was always right in 2.1.0. Page: [final-score-after-walkoff](fixes/final-score-after-walkoff.md).

## 7. Testing on three systems
We can play a build on Windows, macOS and Linux against each other in private sessions, with scripted and with manual input, and compare the stat files of both sides event by event. For each test we write down the build, the systems, the number of tries and what was not covered. If you have a build that needs this, send it.

## 8. Draft sheet to rosters
Front Office reads a draft from CSV (club, ten players, hands, numbers, stadium) and writes one roster file per club. That is close to phase 1b. We can turn the same export into a script for the Google Sheet template.

## 9. Two improvements for the roster window
For nuche17's branch `roster-manager`, one commit each:

- [`roster/clear-player-keys`](fixes/roster-clear-player-keys.md): another character no longer takes over the old player's ID, name and look. Picking the first character again before saving brings them back. **Take this one first.**
- [`roster/show-player-names`](fixes/roster-show-player-names.md): shows name and number beside the character, in the table and on the diamond. Rosters without these keys look exactly as before.

![The roster window with three DKs who have names and numbers](fixes/roster-show-player-names.png)
