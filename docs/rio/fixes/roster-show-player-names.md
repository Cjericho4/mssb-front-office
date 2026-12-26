# Three DKs in the roster window, and nobody knows who is who

This change is for the roster window on Rio's branch `roster-manager`. It is not in any release.

## 1. Problem

A team can have the same character several times. With three DKs, the roster window shows "DK" three times, in the table and on the diamond. After a swap you cannot tell which DK is which.

A roster file can have the answer in it: other programs write `Player Name` and `Jersey Number` for each player. Rio keeps these keys but does not show them.

The code is the same on Windows, macOS and Linux.

## 2. Cause

Nothing is broken. At commit 97f49f67 the window knows only the character:

- the table shows it in `RosterManagerDialog::UpdateEditor` (`Source/Core/DolphinQt/Config/RosterManagerDialog.cpp:485`),
- the diamond in `RosterDiamondWidget::SetRoster` (`RosterDiamondWidget.cpp:68`) and `paintEvent` (line 197).

`Player Name` and `Jersey Number` are in `unknown_fields` (`Source/Core/Core/MSB_Roster.h:40`), which nothing shows.

## 3. Change

![The roster window with three DKs](roster-show-player-names.png)

The names in the picture are made up.

- **Table:** a column "Player" beside the character, with text like "#19 Rocky". It is only there if at least one player of the roster has a name or a number.
- **Diamond:** the player with a name shows it in the big line, and the character moves up beside the position: "CF - DK", "3. #44 Slate". A player without a name looks as before.
- A roster without these keys looks as before. The new column makes the window wider if it is too small, and it stays that wide until you make it smaller.
- The names can only be read. They are saved as they were.

The text comes from files of other people, so:

- only text is read; a number, a list or anything else in these keys counts as missing,
- it becomes one line of at most 40 characters, and what does not fit ends with "…",
- control characters and characters that turn the direction of the text around are taken out,
- it is only drawn as plain text, so HTML in a name is shown as typed and never carried out.

Rejected:

- **The name inside the character box** ("DK - Rocky"). You can type in that box to search for a character, and the text would no longer match one.
- **Names that can be edited.** Then Rio would own the keys. That is your decision and a bigger change.
- **The name as a tooltip only.** You would have to point at each DK to find the right one.
- **A third line on the diamond.** Too small to read at the smallest window size.

## 4. How to test it

1. Put a roster file in the `Rosters` folder of a test user folder. Give three players `"CharID": 2` (DK), and each a `"Player Name"` and a `"Jersey Number"`, both as text in quotes.
2. Open the roster window and choose this roster. Expected: the column "Player" and the diamond show the names.
3. Select the third player and press Move Up. Expected: the name moves with the player.
4. Choose a roster without these keys. Expected: no column "Player", and only characters on the diamond.
5. Write `<b>x</b>` as a name. Expected: you see exactly these characters.

## 5. Tested

All on Linux on 26 December 2026. "Window test" is the real window code of Rio in a small program without a display (Qt 6.8.2, AddressSanitizer), with made-up rosters.

| Build | Test | How often | Result |
|---|---|---|---|
| b4719d7530 | Window test: three DKs, only a name, only a number, neither, Move Up, change to a roster without names, all nine rows visible | 3 | Passes |
| b4719d7530 | Window test with bad names: HTML, line breaks, control characters, turned text, 5000 letters, emoji, stacked accents, `%1`, a number and a list instead of text | 2 | Passes, and nothing to save afterwards |
| 97f49f67 and b4719d7530 | Picture of the window with a roster without names | 1 | Exactly the same picture |
| b4719d7530 | Unit tests of the roster code | 3 | 15 of 15 pass, one of them new |
| Both roster branches together | All window tests and unit tests; another character makes the name go away, the first one brings it back | 1 | Pass |
| Both roster branches together | Build of the whole program | 1 | Builds, no warnings in the roster files |

An earlier version broke long names into two lines, which pushed the ninth player out of the table. The test for "all nine rows visible" was added for this.

## 6. Not tested, and open questions

- Not built or run on Windows or macOS with the change, and not with another font size or a dark theme.
- Not clicked by a person in the full program.
- On this branch alone, a new character keeps the old player's name, because it keeps the keys. `roster/clear-player-keys` solves that. We suggest taking that one first.
- Are `Player Name` and `Jersey Number` the names you want for these keys?
- Should a name be limited to fewer than 40 characters? The column shows about 20 and the diamond about 10.

## 7. Where it is

Branch `roster/show-player-names`, commit b4719d7530, on `roster-manager` 97f49f67. 6 files, 111 lines added, 10 removed: `Core/MSB_Roster.cpp` and `.h`, `DolphinQt/Config/RosterManagerDialog.cpp`, `DolphinQt/Config/RosterDiamondWidget.cpp` and `.h`, `UnitTests/Core/MSB_RosterTest.cpp`. It merges without conflicts with `roster/clear-player-keys`.
