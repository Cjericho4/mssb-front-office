# Rio closes itself when you host without a selected game

## 1. Problem

In Host Match, no game is selected on the first start, or when the game you hosted last is no longer in the list. A click on Host then ends Rio at once, without a message. All systems, Rio 2.3.0.

Rio already solved this itself in its branch `2.3.1_release` (48cd4c503e). This page is only for people who stay on 2.3.0.

## 2. Cause

At commit 7e5b6a54, `NetPlaySetupDialog::accept` (`Source/Core/DolphinQt/NetPlay/NetPlaySetupDialog.cpp:603`) only checks that the list is not empty. It then looks up the selected game with `host_games_map.at(currentIndex())`. With nothing selected the index is -1, and the program ends with `std::out_of_range`.

How it was proven: the crash report of a Mac names this function, and the same clicks on Linux end with "terminate called after throwing an instance of 'std::out_of_range'".

## 3. Change

The check asks for a selected game instead of a list with games in it. The message "You must select a game to host!" was already there. It is the same check as in `2.3.1_release`.

## 4. How to test it

1. Start Rio with a new user folder and one game in the list.
2. Online Play > Host Match, take the tick away from Public Match, leave Game empty, click Host.
3. Expected: the message. Without the change, Rio is gone.
4. Select the game and click Host. Expected: the lobby opens.

## 5. Tested

On 29 December 2026 with a private test build of 2.3.0, because the official program asks an online server for the account first. This function is the same in both.

| Build | System | How often | Result |
|---|---|---|---|
| Without the change | macOS 27.3.1 | 1 | Rio ends |
| Without the change | Linux | 1 | Rio ends |
| With the change | Linux | 1 | The message, and after selecting the game the lobby |

## 6. Not tested

- The change on Windows and macOS.
- A remembered game that is no longer in the list. It leads to the same index -1, but we only tried the first start.

## 7. Where it is

Branch `fix/host-without-game`, commit 8bd97483e8, on Rio's official `master` 7e5b6a54. One line in `DolphinQt/NetPlay/NetPlaySetupDialog.cpp`.
