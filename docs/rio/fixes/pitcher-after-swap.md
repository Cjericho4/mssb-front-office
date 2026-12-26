# Stream Helper: the old pitcher stays for one more pitch

For ProjectRioStreamHelper (PRSH).

## 1. Problem

A player changes the pitcher in the pause menu. During the next pitch, the overlay still shows the old pitcher, with the old pitcher's hand. It is right when the pitch is over. All systems, PRSH 2.1.0 with Rio 2.3.0.

## 2. Cause

Rio 2.3.0 writes two HUD updates for each pitch, "a" at the start and "b" at the end. After a swap, the "a" update already has the new "Pitcher Roster Loc", but still the old "Fielding Position" of every player. That is a fault in Rio, see [hud-positions-after-swap](hud-positions-after-swap.md).

At commit d2c6475, `parse_game_data` in `server/rio/provider.py` (line 476) takes the pitcher from the positions: whoever plays P. It does not look at the pitcher's own field.

How it was proven: in a real game, update 24a said pitcher 0, but its positions had slot 2 at P. The board showed slot 2 until 24b.

## 3. Change

The pitcher is now the player in "Pitcher Roster Loc". The name, the roster slot and the hand all come from that player.

What else came from the positions at that moment:

- **The place P on the field** (`field.P`, and the position beside each player's name). It contradicted the pitcher, so it now has the new one.
- **The place where the new pitcher was before.** Otherwise he would be on the field twice. The old pitcher goes there. That is right if the two were swapped with each other, which is the normal case. After several swaps in one pause it can be wrong for this one pitch, as it was before.
- **All other positions stay as Rio wrote them.** After a swap without the pitcher, the update agrees with itself, so PRSH cannot notice that it is old. The two players are shown at their old places for one pitch, as before. Only the change in Rio solves that.

The slot is used only if it is a whole number from 0 to 8 and that player has a character. If not, the positions decide, as before.

**Older Rio files without the field:** Rio has written "Pitcher Roster Loc" into the HUD since the file was introduced in April 2022. The library that reads the file for PRSH requires it and refuses a file without it, before and after this change. The way back to the positions is for data that does not come from that file.

Rejected:

- **Change only the name and leave the field alone.** Then the board says one thing beside the scoreboard and another on the field.
- **Skip the update if the two disagree.** The count, the batter and the runners in it are right.

With a Rio that has the fix, this change does nothing.

## 4. How to test it

    ./venv/bin/python -m pytest tests/unit/rio/test_pitcher_after_swap.py

By hand, with Rio 2.3.0: pitch once, pause, exchange the pitcher and another player with Swap Positions, go on and pitch. Expected: the overlay shows the new pitcher as soon as the pitch starts, not when it is over.

## 5. Tested

All on Linux with Python 3.12 on 26 December 2026.

| Build | Test | How often | Result |
|---|---|---|---|
| d2c6475 with the new tests | Slots and positions of the real updates 22b to 24b, and bad slots | 1 | 2 of 13 fail, one of them is 24a |
| c103798 | The same | 1 | 13 of 13 pass |
| c103798 | All 138 updates of a recorded game with Rio 2.3.0, against the old code | 1 | Only the 2 updates after a change of pitcher are different. Both now have the positions of the "b" update that follows |
| c103798 | All 130 updates of a recorded game with the fixed Rio | 1 | No difference |
| c103798 | All server tests | 1 | 1776 passed, 3 skipped |
| c103798 | Frontend tests and lint | 1 | 1786 passed, no lint message |

The recorded games were offline against the CPU, without a picture.

## 6. Not tested, and open questions

- A running overlay with this branch during a game, and macOS and Windows.
- A followed online game. It goes through the same code, but no such data with a swap was at hand.

## 7. Where it is

Branch `fix/pitcher-after-swap`, commit c103798, on the official `main` d2c6475. One file changed (28 lines added) and one new test file. It is independent of `fix/runner-roster-slots` and merges with it without conflicts.
