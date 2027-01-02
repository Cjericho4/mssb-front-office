# Superstars are lost after a Fast Reset

## 1. Problem

A game with superstars is started again with Fast Reset. Every superstar is an ordinary player in the new game: no bonus on the stats, and "Superstar" is 0 in the HUD file and the stat file. All systems, Rio 2.3.0.

Rio already solved this itself in 2.3.1 (695dfb4f15). We read that fix in the code and have not tested it in a game. This page is only for people who stay on 2.3.0.

## 2. Cause

Rio puts the right superstar flags into the payload of the Boot To Match code (`Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp:599` at commit 7e5b6a54). The Gecko code itself (`TestBoot_ApplyGameState` in "Boot To Match.c", ProjectRio-Modding) writes them to `inMemRoster[team][slot].stats.UnusedBytes[0]`. Nothing in the game reads that byte.

A superstar only exists after the lineup menu has called `transferStatsToInMemRoster` (0x800426DC). It sets the player's `charIsStarred` flag, which Rio's stat tracker reads too, adds `superstarStatBonus` to twelve stats, and adds 2 to each of the four stat bars, up to 10. Fast Reset skips that menu.

Proven by comparing the game's memory after a start through the menus with a Fast Reset of the same lineup.

## 3. Change

There are two ways to fix it, and one is enough:

- **In the client** (this branch): a small third Gecko code, 41 lines, does what the menu does for the players in its table. It writes every value from the character's stock row, so repeating it while the match loads cannot add the bonus twice. A lineup without superstars gets the same codes as before.
- **In Boot To Match.c** (separate change for ProjectRio-Modding, see [boot-to-match-new-match.md](boot-to-match-new-match.md)): call the game's own function, as Instant Randoms already does. This is the cleaner fix, but the client's built-in copy of the code then has to be refreshed.

If both are used at the same time, the result is the same, by reading: the client's code writes fixed values.

## 4. How to test it

1. Start an exhibition match with some superstars on both teams, and play to the second pitch.
2. Quit, and start again with Fast Reset from that HUD file.
3. Open the new `decoded.hud.json`.

Expected: "Superstar" is 1 for exactly the same players. Without the change it is 0 for all.

Both NetPlay players need the same build.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| Rio 2.3.0 line without the change, 5 superstars | Linux | 24 Dec 2026 | 1 | 0 superstars, no bonus |
| With the change, same lineup | Linux | 24 Dec 2026 | 1 | the same 5; all 18 roster rows equal to a start through the menus, apart from the unused byte |
| With the change, no superstars | Linux | 24 Dec 2026 | 1 | same as before the change |
| With the change, bottom of the 2nd, 6 superstars | Linux | 24 Dec 2026 | 1 | the right 6 |
| The Gecko code on a PowerPC emulator | - | 24 Dec 2026 | 64 cases | right, no other memory changed |
| `fix/fast-reset-superstars`, unit tests | Linux | 26 Dec 2026 | 1 | 34 of 34 test programs pass |
| Old code with the new tests | Linux | 26 Dec 2026 | 1 | both new tests fail |

The first four were made with a private build of 2.3.0 that has the same change.

## 6. Not tested, and open questions

- NetPlay, a full game with superstars after a Fast Reset, macOS and Windows.
- Which of the two ways do you prefer?

## 7. Where it is

Branch `fix/fast-reset-superstars`, commit 60e63cdfef, on Rio's official `master` 7e5b6a54. Changed: `Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp` (74 lines added). New: 98 lines of tests in `MSB_HUDStateLoaderTest.cpp` and the assembly source `docs/BootToMatchSuperstars.s`.
