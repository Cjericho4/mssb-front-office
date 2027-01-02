# Prototype: looks that follow the players on a roster

A prototype for Rio's coming rosters, not a bug fix. It shows how custom textures can belong to a player instead of to a character.

> **Names since January 2027:** the roster keys are now `Home Uniform` and `Away Uniform`, and the pictures go to `Load/Uniforms/<pack>/<character>/<uniform>/tex1_….png`. Away falls back to Home. There is no `looks.json` any more. Front Office writes this layout. Released Rio (2.3.2) keeps the keys but does not show uniforms. The tests below were made with the older names and folder.

## 1. Problem

Rio finds a custom texture by the texture's content. Two copies of a character have the same content, so they always look the same. Different characters share pictures as well: 144 of the 494 character pictures belong to more than one character.

VicklessFalcon's Gecko code "Duplicate Character Textures" (ProjectRio-Modding pull request 26) gives each copy its own textures, by counting the copies in the batting order. But the first DK and the first Toad of a team still ask for the same glove. And the files have to be renamed for every lineup.

Wanted: a roster names a look for each player, and the look follows the player to any batting order, team or port.

## 2. Cause

In `Source/Core/VideoCommon/HiresTextures.cpp`, the name of a texture is made from a hash of its data. Nothing in it says which player the texture belongs to. This is by design in Dolphin.

## 3. Change

**In the Gecko code.** It gets a table with one marker for each of the 18 roster spots, which the client fills in. The marker is added to byte 7 of each picture of that player's model, once for each picture. If the table is empty, the code does exactly what pull request 26 does, with the same file names. 94 lines instead of 79.

**In the client.**

- `MSBPlayerLooks::StartMatch` takes the final lineup of both players and the folder with their looks. Nothing calls it yet: that is for the lobby.
- It checks the looks. Rosters and looks come from other players, so nothing in them is trusted: names can never be paths, only texture names are accepted, the character and the SHA-256 must match, and sizes are limited. If something is wrong, the player keeps the normal textures and the log says why.
- `HiresTexture` finds the picture: it takes each active marker away again and looks for the name in that player's look.
- A marked picture without a file in the look uses the normal texture pack.
- The looks end when the game goes back to its menus or stops. Rio's stat tracker sees that the match's part of the game was unloaded.
- NetPlay: the table only depends on the rosters, the batting order and who is away. Both clients run the host's code. If the lineups differ, the game does not start and the chat says why. A player without the looks folder sees normal textures and stays in sync.

**A fault that was fixed on 26 December 2026.** If a game was stopped during a match or on its result screen, nobody wore a look in the next match of the same session. The tracker lives as long as the program. In the next game it still remembered the match that was stopped, saw no match on the first frame, and ended the looks that had just been set. Now it forgets what it saw when a game starts.

Considered and rejected:

- **A list of all marked names, worked out before the game.** It needs the original pictures, so Rio would have to read the disc, or the looks would need a new format.
- **Copy numbers instead of roster spots.** The shared pictures above clash.
- **Telling the players apart by memory address, without any Gecko code.** Read only, not built. It looks possible and has advantages: no changed game memory, no table to keep equal. The texture cache would have to mix the roster spot into its hash. The graphics thread runs behind the game, so the spots have to be noted when a model is loaded.

**The folder with the looks, as it was tested:** `looks.json` lists each look with its character and pictures. `<look>/<picture>.png` has the pictures, named like custom textures for the unchanged game.

## 4. How to test it

The branch has a commit for testing only. It starts a new match from `LookTest/match.json` in the user folder.

1. Put two rosters, their looks and `match.json` into `LookTest`. Turn on Load Custom Textures.
2. Start the game and play an inning.
3. Change the batting order in `match.json`, swap the two players, and start again. Do not touch the looks.

Expected: every player wears his own look in both games, at bat, on base and in the field. Players without a look are normal.

NetPlay: use the same files on both computers. With different lineups the game must not start. Without the looks folder on one side it must start and stay in sync.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| Gecko code on a PowerPC emulator | - | 25 Dec 2026 | all 54 characters, 18 spots | 8,892 names, all different and as expected |
| The same, table empty | - | 25 Dec 2026 | 540 loads | byte for byte the same as pull request 26 |
| 69bbc34e | Linux, Vulkan | 25 Dec 2026 | 2 lineups, 200 s each | 62 of 64 model loads right at once, 2 were seen during loading |
| 69bbc34e, with a normal texture pack | Linux, Vulkan | 25 Dec 2026 | 1 | looks kept, other pictures from the pack |
| 69bbc34e, same match with and without looks | Linux | 25 Dec 2026 | 1 pair, 2.3 minutes | same game state |
| 6dca394f | macOS, Metal, and Linux, Vulkan | 25 Dec 2026 | offline: 2 lineups and the pack, on each | right |
| 6dca394f, NetPlay | macOS with Linux | 25 Dec 2026 | 2 games of one inning | right looks, 74 of 74 HUD updates equal, no desync |
| 6dca394f, NetPlay, different lineups | macOS with Linux | 25 Dec 2026 | 1 | refused, with the message |
| 6dca394f, NetPlay, looks missing on one side | macOS with Linux | 25 Dec 2026 | 1, three batters | normal textures on that side, 19 of 19 updates equal |
| fc471ab2 | Linux, Vulkan | 26 Dec 2026 | 2 lineups, 65 and 100 s | 45 of 45 model loads right, 38 of 38 test programs pass |
| 0598dfcc, NetPlay, several matches in one lobby | Linux, no video output, log only | 26 Dec 2026 | four matches in a row, each stopped while it ran | looks on both sides in every match. Before the fix: none in the second match |
| The same, stopped on the result screen | Linux, log only | 26 Dec 2026 | 1 before, 1 after | before: no looks in the next match. After: looks on both sides |
| The same, Fast Reset after a stopped match | Linux, log only | 26 Dec 2026 | 1 | looks on both sides |
| 0598dfcc, offline, with pictures | Linux, Vulkan | 26 Dec 2026 | 3 matches in one session, then 1 from the menus | right looks in all three, normal characters in the menu match |

Cost: about 75 microseconds for each new texture with 5 looks, 0.7 milliseconds at most, about 50 times a second.

## 6. Not tested, and open questions

- A full game, the MVP screen, 18 looks at the same time, and superstars together with looks.
- Windows: see the table.
- A pack file with a wildcard for the texture hash can miss a marked palette texture.
- **For the Rio developers:** Would you rather have the markers or the memory addresses? Are the roster keys `Home Uniform`, `Away Uniform` and `Texture Pack` all right? When does the lobby know the final lineup, and can it call `StartMatch` then? How should the looks reach the other player?
- Editing a roster in the roster manager keeps the extra keys when the character changes. The new character then has the old player's look, and Rio refuses it because the character does not match.

## 7. Where it is

Branch `private/roster-looks`, on Rio's `roster-manager` 97f49f67. The prototype is commit a8bf873a and the build fix 6dca394f: 11 files in the client (630 lines added, 28 removed) and 402 lines of tests. The Gecko code is one commit on pull request 26 (40 lines added, 3 removed). The same branch also has commits that only our tests need. The fix for stopped games is `0598dfcc93` on `private/league-preview-fixes`.
