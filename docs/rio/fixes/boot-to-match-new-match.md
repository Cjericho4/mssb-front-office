# Starting a new match with Boot To Match: chemistry stars and superstars

For ProjectRio-Modding, `Gecko Codes/Global/Boot To Match.c`. These are two separate changes to the Gecko code, made to find out whether Boot To Match can start a new match (0-0, first inning) straight from saved rosters.

## 1. Problem

A new match that is started with Boot To Match differs from the same match started through the menus:

- both teams start with 0 team stars instead of the stars that their chemistry gives,
- superstars are ordinary players.

All systems, ProjectRio-Modding `main` at b5aa419c.

## 2. Cause

**Chemistry stars.** `initializeGame` copies `startingChemStars` into `TeamStars`, or 0 with star skills off. The draft menu fills `chemWCaptain` for each pick and averages it into `startingChemStars`. Boot To Match does neither, so the value stays 0.

**Superstars.** `TestBoot_ApplyGameState` writes the flag to `inMemRoster[team][slot].stats.UnusedBytes[0]`, a byte that nothing in the game reads. The lineup menu calls `transferStatsToInMemRoster` (0x800426DC) instead.

Both were read in the decompiled game and in the C file, and shown by comparing the game's memory after a start through the menus and after a boot.

## 3. Change

- **Chemistry stars:** while the match is staged, fill `chemWCaptain` and call the game's own function 0x800670A0 for both teams. A value of `0xFF` in `stars_p1` and `stars_p2` means "keep the game's stars".
- **Superstars:** after the roster is built, call `transferStatsToInMemRoster` once for each starred player, as Instant Randoms does. The write to the unused byte is removed.

The payload keeps its size (336 bytes) and all offsets. The client's built-in copy of the code has to be refreshed, because the code around the payload changed.

**A new match needs no new fields.** The client can use `apply_state = 1` with inning 1, top half, all scores and counts 0, `apply_order = 1`, current batters 1 and 1, stamina `0xFFFF` and stars `0xFF`. With `apply_state = 0` the batting order and the positions are right, but the hands are lost.

Rejected: working out the stars in the client. The game's function also sees codes that change the chemistry table, such as "Everyone Has Chemistry".

## 4. How to test it

1. Set up a match in the menus. Choose teams with different chemistry and give some players superstar status. Note the team stars and the players' stats at the first pitch.
2. Boot the same lineup with Boot To Match as a new match.
3. Compare team stars, stats and the superstar marks.

Expected: everything is the same.

## 5. Tested

All on Linux with Rio 2.3.0, offline, one player against the computer, 25 December 2026, one run each. The code was built with CGecko 70ae670. As a check on the tools: pull request 24, built the same way, is word for word the copy inside Rio 2.3.0.

| Start | Team stars P1 / P2 | Superstars |
|---|---|---|
| Menus | 5 / 2 | 5 |
| `main`, new match | 0 / 0 | 0 |
| Both changes, new match | 5 / 2 | the same 5 |
| Both changes, with "Everyone Has Chemistry" | 5 / 5 | the same 5 |
| `main` and the superstar change alone, no superstars | same | nothing else changes |

With both changes, these were equal to the start through the menus: all 18 roster rows, batting order, positions, captain, logo, stamina, scores, count, the nine fielders and the pitcher. Another run had a shuffled batting order and 10 changed hands; all were right.

## 6. Not tested, and open questions

- Two human players, NetPlay, star skills off, mercy off, and playing past the first pitch.
- The changed code inside the client.
- **A booted match does not get some menu settings.** Shown in the runs: night at Mario Stadium, and the strength of the computer player. By reading: easy batting, automatic fielding and running, and drop spots stay at their defaults; Toy Field is not on the stadium table. "Default Competitive Rules" turns drop spots off when there are superstars, but works on the settings screen, so a booted match keeps them on. Should these go into the payload?
- The Game ID needs no change: the client makes a new one for every match since 2.3.0. If the new match uses the Fast Reset route, the stat file says "Loaded from HUD: 1". Is that wanted?

## 7. Where it is

Two patches against `main` b5aa419c, not published: `superstars.diff` (31 lines added, 7 removed) and `chemistry-stars.diff` (31 added, 4 removed). They apply in either order, and each merges with pull request 24 without a conflict. Local branches `superstars` (ac7c079) and `chem-stars` (226a2fb).
