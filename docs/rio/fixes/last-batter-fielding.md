# The last batter of a game is missing in "Batters Per Position"

## 1. Problem

In the stat file of a finished game, "Batters Per Position" is one too low for all nine fielders who were on the field at the end. The pitcher's "Batters Faced" of the same game is right. All systems, Rio 2.3.0 and older versions.

## 2. Cause

At commit 7e5b6a54, `StatTracker::lookForTriggerEvents` in `Source/Core/Core/MSB_StatTracker.cpp`:

- A batter is counted for the fielders when the game goes on to the next batter (`incrementBattersForPosition`, line 554).
- The end of the game is another branch (line 566). There is no next batter, and nothing is counted.

Proven on saved games: the count was one too low in 63 of 63 finished games of official versions that we checked, and in five test games with 2.3.0. A unit test shows the same.

## 3. Change

When the game ends, the last batter is counted if the last play ended the at bat. A pickoff, or a runner who is caught stealing for the last out, does not end an at bat and adds nobody. The game counts "Batters Faced" by the same rule.

Rejected: counting always at the end of the game. That would be one too high after a pickoff or a caught runner.

**This changes numbers in the stat file.** No field is added or renamed. Games recorded with old and new versions differ by one batter per final fielder.

## 4. How to test it

1. Play a short game to its end, for example one inning.
2. Open the decoded stat file. For the team that was in the field last, add up "Batters Per Position" over all positions of one player who never left the field.
3. Compare with "Batters Faced" of all pitchers of that team.

Expected: the same number. Without the change it is one lower.

Unit test: `MSBStatTrackerTest` plays the end of a game by writing its state to emulated memory.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| `fix/last-batter-fielding`, unit tests | Linux | 26 Dec 2026 | 1 | 35 of 35 test programs pass |
| Old code with the new test | Linux | 26 Dec 2026 | 1 | strikeout and home run fail, the other two pass |

The four cases are a strikeout, a walk-off home run, a caught runner and a pickoff as the last play.

## 6. Not tested, and open questions

- A real game to its end with this branch.
- Should old games on the website be corrected? One batter for each fielder of the final defense is missing in every finished game.
- A related case is not part of this change: after an inning that ends on the bases, the same batter leads off the next one. From the source it looks right in 2.3.0, but only thanks to the order of two checks.

## 7. Where it is

Branch `fix/last-batter-fielding`, commit 3b691b29ca, on Rio's official `master` 7e5b6a54. Changed: `Core/MSB_StatTracker.cpp` and `.h` (7 lines added). New: `UnitTests/Core/MSBStatTrackerTest.cpp` (281 lines).
