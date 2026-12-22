# Local OBS player labels

Use one copy of Project Rio Stream Helper (PRSH) on each streaming computer.
A League Desk label reads only the local feed. PRSH can make separate requests to Rio for player statistics. With a selected mode, these lookups can include both usernames and the mode. Confirm this with both streamers. See PRSH `server/rio/provider.py` and `server/rio/stats_api.py` at revision `535b3e2`.

Keep the local URL private. Anyone with access to it on the same computer can read the confirmed lineups and Rio player names. The two streamers use different URLs.

1. In PRSH, open **Connections → Project Rio**. Select the local `decoded.hud.json` file. See the [PRSH setup instructions](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/README.md#project-rio).
2. Use the live HUD feed on Scoreboard 1. Turn off sample data. Remove Rio name overrides.
3. Keep the game at the start. For a local practice only, the organizer can select **Schedule → Link live game… → Watch first pitch…**. On a receiving device select **Open matchup… → Capture opening… → Watch first pitch…**. Select the local Rio user folder.
4. Wait for **Files verified** on both devices. Check that each player has activated the correct pack in Rio. Start play. Rio writes event `0a` when the first pitch or pickoff begins. The next write can replace it. Do not copy an old report into this folder.
5. Compare both live IDs. If the organizer plays from the schedule, confirm **Link game** there. On each streaming computer select **OBS player labels… → Start OBS labels…**. Select the same Rio user folder. Keep League Desk and PRSH open. If the watch fails, keep the labels hidden.
6. Copy the private URL. Add an OBS Browser Source. Leave **Local file** off. Paste the URL. Set the width to 880 and the height to 130. The link works on this computer for this game only. Repeat the setup after a restart or for the next game.
7. Check both names against the first pitch. Change the pitcher in rehearsal. Check the first pitch after the change. Confirm the new number even when both players use the same character. The [pitcher check](pitcher-sync.md) covers a timing difference in Rio and PRSH.
8. Hide the source during a pause. Use **OBS controls** to see the URL again. Select **Stop OBS labels** at the end of play or after an abort. A new link replaces the previous one. Closing the application stops the local service.

A commissioner who does not run Rio cannot read the opening event from a remote game. Have both streamers [save a result](stock-report-contract.md) from the received matchup. Compare both files on the organizer’s computer. Use **Use a saved HUD…** on the organizer’s device only with a retained opening event and verified provenance. Never combine concurrent backup copies by overwriting the season.

A large lead can cause [early game-over flags](early-final.md) even with mercy disabled. A hidden label cannot establish that play has stopped. Follow the [book and final score guide](stock-book.md). The final HUD can show an earlier score on a walk-off. Hide the live sources immediately at the finish. Do not wait for the timeout.

## Data and limits

The page uses a Socket.IO client at `http://127.0.0.1:5260` with WebSocket transport.
It requests [v1.state.get](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/api/v1/state.py#L53-L62) for `score.1`.
State events trigger a new read. The page also checks every three seconds.
It sends no roster edits or scoreboard updates.

The app listens only on IPv4 loopback. It chooses a free port and a new random path. It serves the label page and a minimal JSON frame. It rejects other paths, foreign origins and writes. The URL does not give access to the folder. The page replaces permanent player IDs with local side and slot labels.

The browser requests a frame about every 200 milliseconds while a board is available. League Desk checks the official HUD against the confirmed lineup. The frame includes the game and event IDs, inning, half, scores and three roster indices. These are the batter, direct pitcher and pitcher from the position map.

`watchVerified` compares these fields with Stream Helper. Use the direct pitcher for the label. Keep the names hidden if the inputs conflict. A field change can move a player without changing the roster index. Identical native players cannot establish their own identity. Both participants must verify the original batting order before play.

The display clears on a disconnect, request timeout, restored board, ended game, matching result file, invalid frame or mismatch. A transient write can briefly clear the names. The local request timeout is 1.5 seconds. The Stream Helper request timeout is four seconds.
A board can retain its last state when the HUD stops updating.
Start PRSH before play. If PRSH starts during play, wait for a new pitch.
Do not copy an old HUD file into the watched folder. PRSH can treat an identical rewrite as a live event.
The page hides the labels after 90 seconds without a change to the displayed state, pitch count or outs.
A long pause can trigger this safeguard. Wait for a new play.

## Verification

Run `node --test selftest/season-overlay.test.mjs` in the app directory.
The tests use synthetic identities and a mock socket. The [browser tests](../demo/README.md) also exercise the local page and native feed. The separate Stream Helper checks below test the board connection by itself.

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
