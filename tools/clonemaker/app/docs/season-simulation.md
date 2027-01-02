# Simulate a regular season

Run this optional regression from `tools/clonemaker/app` with Node.js 22 or later.

```sh
node selftest/season-long.mjs
```

The test runs in memory by default. To test restoration in the application, use `node selftest/season-long.mjs --save-example Demo.season.json`. Choose a new filename. Open **Restore backup…** in Front Office and review **Standings** and **Season stats**. This example puts invented data in the score tables. Keep it separate from any real season. It needs no disc, account, artwork, server or emulator. A failed assertion stops the run.

## Read the two results separately

**Stock export check.** Each series has three decisive games. The losing club needs a Superstar in Game 2. At least one club needs a Superstar in Game 3. For Rio 2.3.0 the Fast Reset guard must block 182 of 273 lineups. For Rio 2.3.2 it must pass all of them. The test never exports a pack or starts a game.

**Hypothetical ledger check.** All 273 outcomes are fabricated. The test supplies placeholder fingerprints, synthetic starting HUDs and synthetic decoded reports. Game 1 starts from a file on Rio 2.3.0. Game 2 starts from the menus on 2.3.0. Game 3 starts from a file with Stars on 2.3.2. The simulation assumes that the menu allows duplicate selections, and that both the menu and 2.3.2 apply the requested Stars. It supplies no evidence that an approved mode supports these steps. The sample events cover all 18 half-innings. They do not simulate baseball physics or reconcile every pitch with the box score.

## What the test checks

- Schedule 14 clubs with ten players each. Check 91 distinct pairings, 39 games per club and 19 or 20 host assignments per club.
- Start three copies of DK per side. Set the last DK as captain on each team. Change the starter each game. Rotate the reserve into Game 3.
- Exchange two matching characters after linking a game and before scoring it. Repeat six times. Check that all saved game records retain the original player IDs and club assignments.
- Serialize the season to JSON after each result. Parse it and run the book and snapshot validators. Reject duplicate player identities and duplicate results.
- Check 4,914 player lines across 140 players. Compare games and hits by player ID. Compare wins, losses, raw runs, head-to-head wins and run differential with a ten-run cap per game.

The synthetic events give each starter a complete game. Real reports can include relief changes. Check fatigue and field changes with both participants.

The summary reports the final JSON size and elapsed milliseconds. The measurements exclude artwork, native backup dialogs, IndexedDB and rendering. This test cannot verify a mode, a live report, a broadcast or NetPlay.
