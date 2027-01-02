# A new character in the roster window gets the old player's ID

This change is for the roster window on Rio's branch `roster-manager`. It is not in any release.

## 1. Problem

A roster file can say who a player is, with extra keys that another program wrote: `Player ID`, `Player Name`, `Jersey Number`, `Home Uniform`, `Away Uniform` (called `Look` and `Away Look` until January 2027). Rio does not know these keys and writes them back as they were.

If you pick another character for a place in the lineup and save, the new character has the keys of the old player. In the file, Mario is then "Rocky, number 19", with the ID and the look that belong to a DK.

Nobody sees this in Rio. A program that reads the file afterwards takes the wrong person for the player.

The code is the same on Windows, macOS and Linux.

## 2. Cause

At commit 97f49f67, `RosterManagerDialog::SetCharacter` (`Source/Core/DolphinQt/Config/RosterManagerDialog.cpp:756`) sets the new character and its hands, and takes away the captain or the star where needed. It does not touch `unknown_fields` (`Source/Core/Core/MSB_Roster.h:40`), where the extra keys are kept.

How it was proven: on macOS, a character was replaced in the real window in two rosters, twice each. All four saved files had the old ID on the new character. The test in section 5 shows the same on Linux.

## 3. Change

The extra keys now belong to the character.

- Another character: the keys go away.
- The first character again, before the roster is saved, reverted or left: the keys come back. This also works after several wrong picks, after clearing the place, and if the player was moved up or down in between.
- After saving, the old player is gone for good.
- Keys on a place that has no character yet stay for the first character that is picked.
- Moving a player and changing the position, hands, star or captain keep the keys, as before.

The logic is one small function, `MSBRoster::ReplaceCharacter`, so that it can be tested without the window. Each player remembers the keys of the characters that were there before. They are never saved.

Rejected:

- **Clear the keys and nothing else.** The smallest change, but a wrong pick followed by the right one loses the ID, and nobody notices.
- **Ask every time.** Most people do not know what the keys are, and the question would come up while they try out characters.
- **Compare with the saved file.** Fails when the player was moved in between, because the place in the lineup is then another one.
- **Clear only the keys that we know.** Rio would need a list of other programs' keys, and a new key would bring the problem back.

One case stays: replacing a DK with another DK is not a change for the window, so the keys stay. A trade between two copies of a character has to be made in the program that wrote the keys.

## 4. How to test it

1. Put a roster file in the `Rosters` folder of a test user folder. Give the first player `"Player ID": "test-1"` next to `"CharID": 2` (DK).
2. Open the roster window and pick Mario for that place. Save.
3. Open the file in a text editor. Expected: the player has no `Player ID`. Without the change: Mario has `test-1`.
4. Restore the file and open the roster again. Pick Mario, then DK again.
5. Expected: Save stays grey, because nothing has changed.

## 5. Tested

All on Linux on 26 December 2026. "Window test" is the real window code of Rio in a small program without a display (Qt 6.8.2, AddressSanitizer), with made-up rosters.

| Build | Test | How often | Result |
|---|---|---|---|
| `roster-manager` 97f49f67 | Window test, replace a player and save | 2 | The old player's keys are on the new character |
| d4face6855 | The same | 2 | Passes: no old keys, the two other DKs keep theirs |
| d4face6855 | Window test, wrong picks and back, clearing the place, moving in between | 2 | Passes: nothing to save |
| d4face6855 | Window test, positions, hands and order | 2 | Passes: everybody keeps the ID |
| d4face6855 | Unit tests of the roster code | 3 | 15 of 15 pass, one of them new |
| Both roster branches together | All window tests and unit tests | 1 | Pass |
| Both roster branches together | Build of the whole program | 1 | Builds, no warnings in the roster files |

## 6. Not tested, and open questions

- Not built or run on Windows or macOS with the change.
- Not clicked by a person in the full program. The test program calls the same functions that the clicks call.
- Is it right that the keys belong to the character? For keys like an ID we think so. If you plan keys that belong to the place in the lineup, they need to be known to Rio.
- "Duplicate" copies the whole roster with its keys, so two rosters then have the same player IDs. That may be wanted (two lineups of one team), and was left alone.

## 7. Where it is

Branch `roster/clear-player-keys`, commit d4face6855, on `roster-manager` 97f49f67. 4 files, 68 lines added, 2 removed: `Core/MSB_Roster.cpp` and `.h`, `DolphinQt/Config/RosterManagerDialog.cpp`, `UnitTests/Core/MSB_RosterTest.cpp`. It merges without conflicts with `roster/show-player-names`.
