# After a swap, the next HUD update still has the old positions

## 1. Problem

You swap players in the pause menu and go on. The first HUD update after that, the one at the start of the pitch, still shows every player at the old position. The update at the end of the pitch is right.

If you changed the pitcher, that first update contradicts itself: "Pitcher Roster Loc" is the new pitcher, but "Fielding Position" still says P for the old one. An overlay that looks for the player at P shows the wrong pitcher for one pitch.

Seen in the public Rio 2.3.0 on Linux, offline, and before that in NetPlay between a Mac and a Linux computer, where both computers wrote the same wrong update. The code is the same on Windows. It is also the same on the branch `roster-manager` (97f49f67).

## 2. Cause

At commit 7e5b6a54, in `Source/Core/Core/MSB_StatTracker.cpp`:

1. A pause sends the tracker back to the start of the event (line 304). When the game goes on, `logEventState` reads the pitcher from the game (called at line 239, read at line 783). That is the new pitcher.
2. The positions are kept in `m_fielder_tracker`. They are read at the first event of the game (`initTracker`, line 262) and after that only when a pitch is thrown (`evaluateFielders`, line 337).
3. When the pitch is thrown, the "a" update is written first (lines 312 to 330). `evaluateFielders` comes after it. So the update has the positions of the pitch before.

The game itself is not late. Its table of positions changes when you choose "Return to Game", seconds before the pitch, together with the pitcher and the players on the field.

How it was proven: a game was played with the public 2.3.0 while the table was read from the game's memory, and every HUD update was kept. See section 5.

### What else is affected

- **Final stat file, after a pitch: right.** The first pitch after a swap, its batter and its outs count for the new positions, because the positions are read before the play ends.
- **Final stat file, after a pickoff: wrong.** A pickoff is not a pitch. If the first thing after a swap is a pickoff that gets the runner out, "Batter Outs Per Position" counts the out for the old positions of all swapped players. Shown in a test, not in a real game.
- **Fast Reset: probably wrong for one pitch.** It takes the positions from the last HUD file. If a game breaks off during the first pitch after a swap, that file has the old positions, so the swap would be lost. This was only read in `MSB_HUDStateLoader.cpp` (line 378 and after), not run.

## 3. Change

The tracker now also reads the positions at the start of each event, right after the pitcher. After a pause it goes through that place anyway, so the "a" update has both from the same moment.

Reading and counting were one function. They are two now, so that a pitch is still counted once. The position at the pitch is still read as before.

Rejected:

- **Call `evaluateFielders` before the update is written.** One moved line, but a pickoff would still use the old positions.
- **Write "Pitcher Roster Loc" from the positions.** Then the update agrees with itself, but both are old.

No field of the HUD or stat files is added or renamed.

**For programs that read the HUD of Rio 2.3.0:** in an "a" update, take the pitcher from "Pitcher Roster Loc". If the player at P is somebody else, the positions are old. Keep the last ones and wait for the "b" update.

## 4. How to test it

1. Start a game and pitch once.
2. Pause, choose Swap Positions, exchange the pitcher and the catcher, choose OK and Return to Game.
3. Pitch once. A script that copies the file on every change is the easiest way to see it. Look at the copies of `HudFiles/decoded.hud.json`. "Event Num" ends with "a".
4. Expected: the player whose "Fielding Position" is "P" is the one in "Pitcher Roster Loc". Without the change it is the old pitcher.

## 5. Tested

All on Linux on 26 December 2026. The games were offline against the CPU, without a picture. A script made three swaps in the pause menu in the first inning (CF and SS, P and C, P and CF), then played on, and kept every HUD update.

| Build | Test | How often | Result |
|---|---|---|---|
| Public Rio 2.3.0 | Game with three swaps | 1 | All three "a" updates after a swap have the old positions. Two of them name two pitchers. The "b" updates are right. 138 updates, up to the 4th inning |
| Public Rio 2.3.0 | Stat file of that game against the plays | 1 | Batters and outs per position are right |
| 2d92ff8f8b | Game with three swaps | 1 | All "a" updates have the new positions, none names two pitchers. 130 updates, up to the 4th inning |
| 2d92ff8f8b | Stat file of that game against the plays | 1 | Batters and outs per position are right |
| 7e5b6a54 with the new tests | Swap before a pitch, swap before a pickoff | 1 | Both fail |
| 2d92ff8f8b | The same tests | 1 | Both pass |
| 2d92ff8f8b | All unit tests | 1 | 35 of 35 programs pass |
| 2d92ff8f8b | Almost all unit tests in one program, similar to the Windows project (Linux compiler) | 1 | 1218 of 1218 pass |

## 6. Not tested, and open questions

- Not built or run on Windows or macOS, and not in NetPlay with the change.
- A real pickoff right after a swap, and Fast Reset from such an update.
- The branch for Dolphin 2612 has the same order (`MSB_StatTracker.cpp`, lines 240, 263, 313 and 338 at 1c0233cb). Only read, not run.

## 7. Where it is

Branch `fix/hud-positions-after-swap`, commit 2d92ff8f8b, on Rio's official `master` 7e5b6a54. 5 files, 216 lines added, 3 removed. The change itself is 14 lines in `Core/MSB_StatTracker.cpp` and `.h`; the rest is the test. It merges without conflicts with the other fixes and with `roster-manager`.
