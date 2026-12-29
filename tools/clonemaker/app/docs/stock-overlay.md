# Local OBS player labels

Use one copy of Project Rio Stream Helper (PRSH) on each streaming computer.
A Front Office label reads only the local feed. PRSH can make separate requests to Rio for player statistics. With a selected mode, these lookups can include both usernames and the mode. Confirm this with both streamers. See PRSH `server/rio/provider.py` and `server/rio/stats_api.py` at revision `535b3e2`.

Keep the local URL private. Anyone with access to it on the same computer can read the confirmed lineups and Rio player names. The two streamers use different URLs.

1. In PRSH, open **Connections → Project Rio**. Select the local `decoded.hud.json` file. See the [PRSH setup instructions](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/README.md#project-rio).
2. Use the live HUD feed on Scoreboard 1. Turn off sample data. Remove Rio name overrides.
3. Keep the game at the start. For a local practice only, the organizer can select **Schedule → Link live game… → Watch first pitch…**. On a receiving device select **Open matchup… → Capture opening… → Watch first pitch…**. Select the local Rio user folder.
4. Wait for **Files verified** on both devices. Check that each player has activated the correct pack in Rio. Start play. Rio writes event `0a` when the first pitch or pickoff begins. The next write can replace it. Do not copy an old report into this folder.
5. Compare both live IDs. If the organizer plays from the schedule, confirm **Link game** there. On each streaming computer select **OBS player labels… → Start OBS labels…**. Select the same Rio user folder. Keep Front Office and PRSH open. If the watch fails, keep the labels hidden.
6. Copy the private URL. Add an OBS Browser Source. Leave **Local file** off. Paste the URL. Set the width to 880 and the height to 130. The link works on this computer for this game only. Repeat the setup after a restart or for the next game.
7. Check both names against the first pitch. Change the pitcher in rehearsal. Check the first pitch after the change. Confirm the new number even when both players use the same character. The [pitcher check](pitcher-sync.md) covers a timing difference in Rio and PRSH.
8. Hide the source during a pause. Use **OBS controls** to see the URL again. Select **Stop OBS labels** at the end of play or after an abort. A new link replaces the previous one. Closing the application stops the local service.

A commissioner who does not run Rio cannot read the opening event from a remote game. Have both streamers [save a result](stock-report-contract.md) from the received matchup. Compare both files on the organizer’s computer. Use **Use a saved HUD…** on the organizer’s device only with a retained opening event and verified provenance. Never combine concurrent backup copies by overwriting the season.

A large lead can cause [early game-over flags](early-final.md) even with mercy disabled. A hidden label cannot establish that play has stopped. Follow the [book and final score guide](stock-book.md). The final HUD can show an earlier score on a walk-off. Hide the live sources immediately at the finish. Do not wait for the timeout.

## Runners

Use the same browser source for the batter, pitcher and runners. Keep the size at 880 × 130.
When a base is occupied, check its label and number. Empty bases have no label.
If a name already ends in the uniform number, the label shows the number once.

Confirm the batting order before you link a game. The verified lineup maps a batting club and roster slot to a league player.
The page uses local slot IDs. It does not receive permanent league IDs.
A field change does not change the roster slot. A new batting order needs a new confirmed lineup.

## Data and limits

Keep PRSH on port 5260. Use Scoreboard 1 for the local game.
The native app reads only `GET http://127.0.0.1:5260/api/v1/state?key=score.1`.
It does not follow redirects or use a network proxy. It accepts up to 512 KiB per reply.
The read timeout is 650 ms. PRSH 2.1 blocks a browser socket from a different port.
Leave its origin checks and LAN settings in place.

The page requests one local frame about every 200 ms.
The app checks the game, settings and both rosters in Rio's decoded HUD.
It sends the HUD slots and selected scoreboard fields in one reply.
The page compares the game ID, mode, inning, half, score, batter, pitcher and team information.
PRSH 2.1 uses a decimal game ID and null for No Game Mode. Rio 2.3.0 uses hexadecimal and -1.
Only a verified practice lineup accepts No Game Mode.

Use the HUD runner slots from first to third. Slot 0 is valid. An empty base uses -1.
Compare each base with PRSH occupancy and the native character.
If the helper supplies runner slots, require all three to match.
If the sources disagree, hide the runner row. Never infer a slot from a character name.
The pitcher label uses the direct slot while the field map changes.

Stop the source at the end of a game. A disconnect, a stale or restored board, a conflicting lineup, a final file or an invalid HUD clears the display.
The page also hides after 90 seconds with no change. Resume play to refresh it.
Save the result before you clear the PRSH board. Clear removes the postgame capture too.

## Verification

Run `cargo test --locked` and `node --test selftest/season-overlay.test.mjs` in the app directory.
Run `npm run test:cards` and `npm run test:two-feeds` in [demo](../demo/README.md).

A private replay used the compiled native feed, Chromium at 880 × 130, official PRSH v2.1.0 at d2c6475 and the runner branch based on fda66c2.
Both servers read the same synthetic Rio 2.3.0 frames. The two loaded-base images matched byte for byte.
Both showed Yellow 84 at first, Blue 51 at second and Red 19 at third.
Both showed White 63 and Purple 27 after the side change. A partial HUD and a result file each hid the cards.
This check covers the browser source. Check the full OBS scenes on both PCs before a broadcast.

## Earlier checks with the retired browser socket

A separate offline check used PRSH revision `535b3e2` and its pinned [pyrio parser](https://github.com/matt-gree/pyrio/blob/16284ca2d8c6794af7ffedc074357a3fe523289c/stat_file_parser.py#L2101-L2162).
A disposable container had no network access.
The check used this path for each local CPU recording.

1. Copy a decoded HUD snapshot to the temporary HUD path.
2. Read it with [HudWatcher.reload](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/hud_watcher.py#L53-L68).
3. Call [RioGameDataProvider.parse_game_data](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/provider.py#L392-L534).
4. Call [apply_parsed_game_to_state](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/apply.py#L104-L247) for Scoreboard 1.
5. Call the registered Socket.IO `v1.state.get` handler directly for `score.1`. Retain only the required scoreboard fields.
6. Check the response with `overlayState` and the corresponding confirmed or reconstructed lineup.

The first live event gave DK 1 and Wario 9. A separate call to [mark_restored](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/boards.py#L120-L136) set the startup recovery flag.
A seventh-inning snapshot gave DK 5 and Bowser 8.
The controller rejected a finished game. A simulated live copy also failed because three superstar flags differed.
The direct handler check did not exercise file change notifications, network transport or OBS rendering.

### Loopback WebSocket check

A second check used the same revisions and an isolated Linux network namespace with only loopback.
A Python container served the official PRSH Socket.IO instance with Uvicorn on 127.0.0.1 port 5260.
The test called [RioGameDataProvider.Start](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/provider.py#L261-L281) and then `boards.mark_restored()` in [startup order](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/server.py#L124-L133).
A Node 22 container shared that namespace. It ran the bundled Socket.IO 4.7.5 client and two copies of `watchOverlay`.
Each copy used a different game ID.

The preloaded opening frame returned `restored: true`.
The test rewrote a temporary HUD file four times.
The [file watcher](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/hud_watcher.py#L70-L96) detected each write.
Each write produced a [v1.state.set_batch](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/state.py#L400-L422) notification with an items array and an augmented array.
A separate client read the `score.1` acknowledgment after each notification.

| HUD write | Observed result |
| --- | --- |
| Same opening event `0a` | PRSH cleared the restored flag. The first client showed DK 1 and Wario 9. |
| Same ID with a synthetic player name | PRSH preserved the accented name. The first client cleared the labels. |
| Seventh inning of a separate rehearsal | Only the second client showed DK 5 and Bowser 8. |
| Final frame of a third game | PRSH reported `game_over: true`. Both clients stayed blank for this game. |

The recordings used a local player and a CPU opponent.
The test did not cover a remote opponent, the full desktop startup sequence, Windows file notifications or OBS rendering.
