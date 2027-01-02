# Fixes and prototypes, 26 December 2026

Every page has the same seven sections: problem, cause, change, how to test it, tested, not tested, where it is.

## Fixes for Rio (on the official `master` 7e5b6a54, version 2.3.0)

| Page | Branch | In short |
|---|---|---|
| [linux-stop-crash](linux-stop-crash.md) | [`fix/linux-stop-crash`](https://github.com/Cjericho4/ProjectRio/tree/fix/linux-stop-crash) | Rio crashes on Linux when a game is stopped |
| [mac-stop-question-crash](mac-stop-question-crash.md) | [`fix/mac-stop-question-crash`](https://github.com/Cjericho4/ProjectRio/tree/fix/mac-stop-question-crash) | Rio closes itself when the game ends while the stop question is open |
| [last-batter-fielding](last-batter-fielding.md) | [`fix/last-batter-fielding`](https://github.com/Cjericho4/ProjectRio/tree/fix/last-batter-fielding) | The last batter is missing in "Batters Per Position" |
| [texture-monitor-freeze](texture-monitor-freeze.md) | [`fix/texture-monitor-freeze`](https://github.com/Cjericho4/ProjectRio/tree/fix/texture-monitor-freeze) | The game freezes with custom textures on |
| [unchanged-textures-reload](unchanged-textures-reload.md) | [`fix/unchanged-textures-reload`](https://github.com/Cjericho4/ProjectRio/tree/fix/unchanged-textures-reload) | Unchanged textures are loaded again and again |
| [texture-packs-searched-twice](texture-packs-searched-twice.md) | [`fix/texture-packs-searched-twice`](https://github.com/Cjericho4/ProjectRio/tree/fix/texture-packs-searched-twice) | False "already inserted" message, deleted textures stay |
| [hud-positions-after-swap](hud-positions-after-swap.md) | [`fix/hud-positions-after-swap`](https://github.com/Cjericho4/ProjectRio/tree/fix/hud-positions-after-swap) | The first HUD update after a swap has the old positions |
| [lobby-game-id](lobby-game-id.md) | [`fix/lobby-game-id`](https://github.com/Cjericho4/ProjectRio/tree/fix/lobby-game-id) | A baseball mod with its own name gets the golf lobby |
| [host-without-game](host-without-game.md) | [`fix/host-without-game`](https://github.com/Cjericho4/ProjectRio/tree/fix/host-without-game) | Rio closes itself when you host without a selected game. Already solved in 2.3.1 |
| [fast-reset-superstars](fast-reset-superstars.md) | [`fix/fast-reset-superstars`](https://github.com/Cjericho4/ProjectRio/tree/fix/fast-reset-superstars) | Superstars are lost after a Fast Reset. Already solved in 2.3.1 |

Each branch has one commit and works alone. They are in our public fork, together in [`fixes/all`](https://github.com/Cjericho4/ProjectRio/tree/fixes/all). Nothing has been sent as a pull request. They change no field of the stat or HUD files. `fix/last-batter-fielding` and `fix/hud-positions-after-swap` correct numbers in the stat file.

## For the roster window (on Rio's branch `roster-manager` 97f49f67, not released)

| Page | Branch | In short |
|---|---|---|
| [roster-clear-player-keys](roster-clear-player-keys.md) | [`roster/clear-player-keys`](https://github.com/Cjericho4/ProjectRio/tree/roster/clear-player-keys) | A new character gets the old player's ID and look |
| [roster-show-player-names](roster-show-player-names.md) | [`roster/show-player-names`](https://github.com/Cjericho4/ProjectRio/tree/roster/show-player-names) | Shows names and numbers, so that three DKs can be told apart |

Each branch has one commit and works alone. They merge without conflicts.

## Other projects

| Page | Project | In short |
|---|---|---|
| [runner-roster-slots](runner-roster-slots.md) | ProjectRioStreamHelper, [`fix/runner-roster-slots`](https://github.com/Cjericho4/ProjectRioStreamHelper/tree/fix/runner-roster-slots) | The roster slot of every runner on the board |
| [pitcher-after-swap](pitcher-after-swap.md) | ProjectRioStreamHelper, [`fix/pitcher-after-swap`](https://github.com/Cjericho4/ProjectRioStreamHelper/tree/fix/pitcher-after-swap) | The right pitcher in the first update after a swap, also with released Rio versions |
| [boot-to-match-new-match](boot-to-match-new-match.md) | ProjectRio-Modding | Chemistry stars and superstars when a new match is booted |
| [final-score-after-walkoff](final-score-after-walkoff.md) | ProjectRioStreamHelper, [`fix/final-score-after-walkoff`](https://github.com/Cjericho4/ProjectRioStreamHelper/tree/fix/final-score-after-walkoff) | A finished game loses "Final" and can go back to live |
| [new-match](new-match.md) | Rio and ProjectRio-Modding | Prototype: starts a new match from two roster files |
| [player-id](player-id.md) | Rio | Prototype: a permanent player ID in the HUD and stat files |
| [player-looks](player-looks.md) | Rio and ProjectRio-Modding | Prototype: custom looks that follow the players on a roster |
