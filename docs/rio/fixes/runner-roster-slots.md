# Stream Helper: which of three equal runners is on base?

For ProjectRioStreamHelper (PRSH).

## 1. Problem

When a team has two or more copies of a character, an overlay cannot tell which of them is on base. The board has the roster slot of the batter and of the pitcher, but only the character's name for a runner. All systems, PRSH 2.1.0.

This is missing data, not a crash. PRSH's own overlays do not use it yet.

## 2. Cause

At commit d2c6475, `parse_game_data` in `server/rio/provider.py` reads the slot of each runner from the HUD frame to look up the name (`_runner_name`), and then drops the slot.

## 3. Change

The board gets `runner1_roster_index`, `runner2_roster_index` and `runner3_roster_index` in `score.{N}`: 0 to 8 as in `batter_roster_index`, or -1 for an empty base. They are taken back to -1 wherever the runners' names are cleared, when the game is over, and when a saved game is loaded at startup.

A slot that is not a whole number from 0 to 8 gives -1. If the feed has a name, the name is kept.

## 4. How to test it

    ./venv/bin/python -m pytest tests/unit/rio/test_runner_slots.py tests/unit/rio/test_provider_parse.py

By hand: play with three copies of a character, get two of them on base, and read `score.1.runner1_roster_index` and `score.1.runner2_roster_index` from the state.

Expected: the slots of the right players, in the order of the batting team's roster.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| `fix/runner-roster-slots`, server tests | Linux, Python 3.12 | 26 Dec 2026 | 1 | 1775 passed, 3 skipped |
| The same, frontend tests and lint | Linux | 26 Dec 2026 | 1 | 1786 passed, no lint message |

The tests use a HUD frame with three copies of a character on base, with the sides as they are and swapped, and a runner who moves up, scores, and is still on base in the last frame of a game.

## 6. Not tested, and open questions

- A real game with this branch, and macOS and Windows.
- Should the names stay on the board after the game is over? The slots are cleared then, the names are not.
- The feed of a followed online game may not have the slots. Then they are -1.

## 7. Where it is

Branch `fix/runner-roster-slots`, commit 5d36108, on the official `main` d2c6475. 4 files changed (26 lines added, 19 removed) and tests in two files.
