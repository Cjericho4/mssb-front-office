# A baseball mod with its own name gets the golf lobby

## 1. Problem

A mod of Mario Superstar Baseball can have its own name in Rio, for example "Baseball with a new name". In NetPlay, Rio then takes it for Mario Golf:

- The host does not see Night Mario Stadium, Disable Replays and Fast Reset.
- Both players see Random 9 and Random 18 in place of Random Stadium.
- The list of public lobbies says "Unknown" in the column "Game".
- The mod is missing in the list of Checksum > Other game.

The game itself starts and runs. All systems, Rio 2.3.0.

## 2. Cause

At commit 7e5b6a54, three places compare the name of the game with the text "Mario Superstar Baseball (GYQE01)":

- the lobby: `NetPlayDialog::UpdateLobbyLayout` (`Source/Core/DolphinQt/NetPlay/NetPlayDialog.cpp:1103`),
- the list of lobbies: `NetPlaySetupDialog::UpdateListBrowser` (`NetPlaySetupDialog.cpp:801`),
- the checksum list: `GameListDialog::PopulateGameList` (`GameListDialog.cpp:53`).

The name comes from `GameFile::GetNetPlayName`: the name that is shown, and the game ID in parentheses. A mod's description file can set the first part. The ID stays GYQE01.

How it was proven: two windows of Rio on one computer without a network, with a description file that changes only the name of the original game.

## 3. Change

All three places look at the game ID, for golf (GFTE01) in the same way.

- **The lobby** gets the ID from the host together with the name. It did so before.
- **The checksum list** asks the game file.
- **The list of lobbies** has only the name, because that is what the server stores. Rio takes the ID from the parentheses at the end. The name in front of them can have parentheses of its own.

![The host's lobby for a mod, before and after](lobby-game-id.png)

![The list of lobbies, before (top) and after (bottom)](lobby-game-id-list.png)

Rows 2 and 4 of the list are mods of baseball and golf. The names in the pictures are made up.

**Together with older versions:** nothing is sent differently. An older host sends the same text to the server and the same ID to the lobby, so the new version recognizes its mods too. An older guest in a mod's lobby still sees the golf buttons on its own screen.

What else uses the name was checked: the label at the top of the lobby, Discord and the remembered choice of the host only show or store it. The choice of game modes and the list of games already used the ID.

Rejected:

- **Look for "GYQE01" anywhere in the name.** A name could contain it.
- **Send the ID to the lobby server as a new field.** The server would have to change, and older hosts would not send it.

## 4. How to test it

1. Write a file `test.json` into your games folder:

       {"type": "dolphin-game-mod-descriptor", "version": 1, "base-file": "<your game>.iso", "display-name": "My test"}

2. Choose "My test (GYQE01)" in Host Match and open the lobby.
3. Expected: Night Mario Stadium, Disable Replays, Fast Reset and Random Stadium. Without the change: Random 9 and Random 18.
4. Open Checksum > Other game. Expected: both games are in the list.

## 5. Tested

All on Linux on 26 December 2026. "Window test" is two running Rio windows, host and guest, on one computer without a network. It used a private test build that has the same three windows as 2.3.0 and this change, because the official program asks an online server for the account first. The list of lobbies came from a made-up server in the same place.

| Build | Test | How often | Result |
|---|---|---|---|
| 2.3.0 and the change | Window test, the game itself: host's lobby, guest's lobby, choice of the game | 1 each | The pictures are exactly the same |
| 2.3.0 | Window test, a mod | 1 | Golf lobby on both sides |
| With the change | Window test, a mod | 1 | Baseball lobby on both sides |
| 2.3.0 and the change | Checksum > Other game | 1 each | The mod was missing, now it is there |
| 2.3.0 and the change | List of lobbies: baseball, a baseball mod, golf, a golf mod | 1 each | MSSB, Unknown, MGTT, Unknown. Now MSSB, MSSB, MGTT, MGTT |
| 35907b5f02 | All unit tests | 1 | 35 of 35 programs pass, one of them new |
| `fixes/all` bdaddc0e8b | Whole program and all unit tests | 1 | Builds, 40 of 40 programs pass |

The unit test covers names with parentheses, with a revision, a golf ID inside the name of a baseball mod, and texts without an ID.

## 6. Not tested, and open questions

- Windows and macOS, and two computers.
- A golf game in the lobby. No golf disc was used. Every game that is not baseball still gets the golf lobby, as before.
- The real list of public lobbies.
- Should a mod be marked as such in the list of lobbies? "MSSB" alone does not say that you need the mod to join. That is a decision for you.

## 7. Where it is

Branch `fix/lobby-game-id`, commit 35907b5f02, on Rio's official `master` 7e5b6a54. `DolphinQt/NetPlay/GameListDialog.cpp`, `NetPlayDialog.cpp` and `NetPlaySetupDialog.cpp`, `UICommon/GameFile.cpp` and `.h`, and a unit test in the new folder `UnitTests/UICommon`.
