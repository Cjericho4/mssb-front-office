# Stream Helper: a finished game goes back to live

For ProjectRioStreamHelper (PRSH).

## 1. Problem

A game is over, and the board shows "Final" for a moment or not at all. Then it goes back to the last inning. After a tie it even stays live, as if the game went on. After other games the score is right, but "Final" is missing. All systems, PRSH 2.1.0. It happens to about one game in three, depending on a few milliseconds.

**The score after a walk-off is right in PRSH 2.1.0.** Rio's last HUD file does have the score from before the play, for example 0-0 when the report says 0-1. But PRSH 2.1.0 adds the runs of the last play itself and shows 0-1, and it puts the result of the report on the board as well. This fix is not needed for that. Older versions of PRSH showed the old score.

## 2. Cause

At commit d2c6475:

1. Rio writes the last HUD file and the report ("stat file") 0 to 4 milliseconds apart (seen in the time stamps of 14 finished games).
2. Two watchers read them: `server/rio/hud_watcher.py` and `server/postgame/watch.py`. Each waits 300 ms for more changes. Which one is first at the board is luck.
3. The report puts score, line score, `game_over` and `half_inning = "Final"` on the board (`_settle_board_entries`, `server/postgame/capture.py:206`).
4. If the HUD file comes second, `apply_parsed_game_to_state` (`server/rio/apply.py:135`) writes the same keys again, with the inning from before the end.

PRSH can often tell from the last HUD file that the game is over, but not after a tie. Then `game_over` goes back to "no".

The same happens later without any luck involved: a restart of PRSH reads the last HUD file again, and a swap of the sides applies it again.

How it was proven: the real server was started without a network, and the last files of real games were written 2 ms apart. See section 5.

## 3. Change

When a HUD frame belongs to the game whose report the board already has, the result of the report stays: score, line score, `game_over` and "Final". They are in the same batch as the rest of the frame, so nothing flickers.

- The game IDs must be the same. The next game's frames, and the report of another game that was picked by hand, change nothing.
- The result is turned the way the frame is seated. A swap after the end is right.
- It is read from the saved state, so it works after a restart.
- If the capture is cleared by hand, the board shows the frame again.

This fits the project's own rule that a game ends when its report appears (`CLAUDE.md`). One sentence was added there.

Rejected:

- **Let the report wait longer.** Then "Final" is always late, and a restart still removes it.
- **Ignore frames after the report.** The last frame also brings the last play and the player stats.

## 4. How to test it

    ./venv/bin/python -m pytest tests/unit/test_postgame_late_frame.py

By hand: finish a game, then restart PRSH. Expected: the board still says "Final". Without the change it shows the last inning.

## 5. Tested

All on Linux with Python 3.12 on 26 December 2026. "Server test" is the real server without a network. The last HUD files and the report of real games were written 2 ms apart, each time with a new game ID.

| Build | Test | How often | Result |
|---|---|---|---|
| d2c6475 | Last HUD file of 15 finished games against their reports. In 3 of them, walk-offs, the raw file has the old score | 1 | The score is right in all 15. 2 ties are not recognized as over |
| d2c6475 | Server test, three walk-offs | 18 | Score always right, "Final" lost 6 times |
| d2c6475 | Server test, a tie | 15 | "Final" lost and the game live again 10 times |
| 19f850e | Server test, three walk-offs | 27 | "Final" and the right score every time |
| 19f850e | Server test, a tie | 15 | "Final" every time |
| 19f850e | Restart of the server after the end | 1 | "Final" stays. Without the change it was not there |
| d2c6475 with the new tests | Unit tests of this change | 1 | 7 of 8 fail |
| 19f850e | The same | 1 | 8 of 8 pass |
| 19f850e | All server tests | 1 | 1771 passed, 3 skipped |
| 19f850e | Frontend tests and lint | 1 | 1786 passed, no lint message |

The unit tests cover both orders, both orientations, a restart, a report that is only half written, the next game, another game's report, a cleared capture, and a second board.

## 6. Not tested, and open questions

- A running overlay in OBS, macOS and Windows.
- With "auto capture" turned off, PRSH does not read the report by itself. The score is still right, but "Final" only comes with a press on Capture. That is the setting's purpose and was left alone.
- If a player quits, Rio also writes a normal report with "Quitter Team". PRSH shows such a game as "Final", before and after this change. Is that what you want?

## 7. Where it is

Branch `fix/final-score-after-walkoff`, commit 19f850e, on the official `main` d2c6475. `server/rio/apply.py` and `server/postgame/capture.py`, one sentence in `CLAUDE.md`, and one new test file. It is independent of the other two branches and merges with them without conflicts.
