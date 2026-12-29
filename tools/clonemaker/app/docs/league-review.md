# League identity and official Rio integration

## Decision

Give each draft pick a permanent player ID. Keep the native character ID for the game. Bind the player to a controller team and batting row for one confirmed game. Use the row for texture lookup only during that game. Use the permanent ID for the season record.

Keep the existing desktop editor. Open Front Office as a separate workflow. Run official Project Rio and Project Rio Stream Helper (PRSH). Keep the league record on one organizer’s computer. Each streamer builds a local pack and reads the local score. This design needs no league Web service. It does require the mode owner to approve the shared texture code.

## Identity and data flow

| Value | Lifetime | Use |
| --- | --- | --- |
| Player ID | Draft pick, including transfers | Personal artwork, number, handedness and totals |
| Team ID | Club | Shared, home and away uniform layers and stadium rights |
| Native character ID | Game character or variant | Model, abilities, animation, stats and character-specific texture layout |
| Season game ID | Scheduled game | Confirmed lineup, trade revision, pack and result |
| Controller team and batting row | Confirmed game | Render key. Team 0 holds the first controller. Team 1 holds the other controller. |
| Side and roster row | Observed game | Resolve a Rio stat line to a player ID in that game. Side 0 is Away. Side 1 is Home. |
| Field position | Current play | Field assignment. A new pitcher can change several assignments. |
| Rio game ID | Live attempt | Link the opening, current broadcast and final report. Use the actual host ID. |
| Rio account | Human competitor | Verify the username and side. An account can control nine separate players. |

1. Import the auction. Generate one UUID for each new pick. Preserve that ID when changing the player’s club, reserve status, number or batting slot.
2. Freeze both orders. Record the full IDs, club, native character, hands, captain, Stars, field assignments, ports and settings. A trade changes future ownership. A linked game keeps its original participants.
3. Resolve club and player layers per native model. The player overlay goes on top. Rebuild the pack after changing either team, a role that changes a row, or a controller assignment. Keep the original file pair for a game already under way.
4. Confirm the full pack and start hashes. The pack digest includes the exact texture code, canonical lineup, starting HUD bytes where applicable, filenames and PNG bytes. The app checks the saved pack order. A saved selection cannot prove which image the game drew. A digest establishes equality. It cannot identify the sender.
5. Read the new decoded event `0a`. Validate all 18 rows, both sides, opening batter and pitcher, mode, stadium and settings. Bind the observed ID. An unidentified substitution or stale start must stop the link.
6. Show an optional read-only OBS source on each stream. Keep PRSH’s normal scoreboard and overlays. Compare `score.1` with the live HUD. Use the [direct pitcher slot](pitcher-sync.md). Never use a captain-first display order to match a stat.
7. Compare both private records. Check the result, pitch sequence and credited lines. Count the game once. Keep the original score. Cap only the standings differential.

A season pack with permanent render tags needs a synchronized map from each actual row to the draft pick. The stock game has no such map. Equal native characters can have the same hands and settings. A character lookup or selection counter cannot recover their identities after a sort. Shared textures also cross character boundaries. A larger tag alone cannot solve either problem.

## Corrections to the initial handoff

| Initial evidence | Finding |
| --- | --- |
| Matching 18 roster rows, including Stars | The first recorder inspected byte +5. A complete CPU game requested three Stars and received none. The tracker reads a separate table. See the [Star review](stock-star-review.md). |
| A roster key can follow home or away | The render key follows controller team and batting row. Team 0 can play Home or Away. Never infer it from who hosts. |
| A lineup change always means a different key | A field-only move preserves the row. A batting-order change before confirmation can change the key. Rebuild and recheck a new confirmed matchup. |
| The file ID identifies a completed game | Rio creates a new live ID. The first decoded frame appears on a pitch or pickoff. A subsequent frame can replace it immediately. |
| The first recorded model sample proves the tag | Model loading can expose stale keys. Separate transitions from stable samples. Check both the row and the field map. Keep an unexplained batter discrepancy open. |
| The MVP always uses player zero | The scene requests a placeholder. The guarded hook checks the actual MVP roster location. Test both teams. A missing or ambiguous winner cannot establish an identity. |
| Menu and file starts are interchangeable | Fast Reset applies an explicit order and captain and includes two model fixes. The menus can sort players again, reset hands and Stars, and select the last matching captain. A menu pilot needs separate approval. |
| A painted pack demonstrates complete uniforms | Earlier work exercised nine looks at bat. Only some field views were inspected. The regression patterns test identity and image transport. They cannot certify seams, legibility or art quality. |
| Official Rio alone provides separate repeat-character looks | Unmodified Rio can load packs, but a pack cannot distinguish identical native textures on its own. Without the mode hook, the keyed replacements do not load. |
| PRSH or Rio automatically receives league IDs | The reviewed interfaces contain account, character, side and slot information. Front Office owns the private join. Public aggregation by draft pick is unproven. |

## Code and online risks

The 65-line private rehearsal uses the USA Exhibition hook at `0x80017814`. Its text SHA-256 is `80d7072480d5b6d1e6ec6a9ce2729ba954952e97c91cb48bafaa4ffcf0058f39`. Check [the LF-terminated code](../src/tournament/stock/league-player-textures.txt) against the organizer’s copy. Do not enable a personal code in an official mode.

- Compute the row as 9 × controller team + batting slot. Use zero-based values. For CMPR textures the exporter marks the first pair of color endpoints. For indexed textures it writes the eight bits of 0x10 plus the row into the low bits of the first eight indices. The exporter and the hook must agree. Rebuild each matchup with this exporter.
- Check the displaced instruction, register use, call sites, table offsets, body model, palette bounds, texture sharing, model reuse and game version. The guard is specific to the checked USA revision and Exhibition path. It does not validate arbitrary modified game assets.
- The alternate loader can retain stale team and slot data. Its Toy Field path falls outside this contract. Check replay, MVP and game transitions separately. Check the state before drawing. Treat any wrong stable sample as a failure.
- Missing replacements expose the changed texels. The earlier byte-7 audit found a transparency risk. Its counts apply only to that retired code. Petey uses indexed textures. Palette changes can change the replacement name. Check both near and far views, including missing-pack behavior.
- Check cache reuse on a second game in the same process. The new folder must have priority. The HUD cannot prove which texture was drawn. Ask both streamers to compare the numbers to the frozen row list.
- The active mode selects its supplied codes on each client. Untagged host synchronization does not prove an approved mode contains this hook. Check for instruction overlap, conflicting writes, timing, other patches and mode revision. Do not change client validation to make a test connect.
- The server selects one starting state. Success in the lobby does not prove local files are equal. Texture packs are local. Different game-memory writes, stale assignments or conflicting hooks require a stop. Do not claim that a render-only intent proves deterministic NetPlay.
- Tagged human games can submit identifying data after the first event. See `MSB_StatTracker.cpp` lines 519–521, 1894–1899 and 2321–2343. PRSH can also request Rio statistics with both usernames and a mode. Get the exact mode configuration and an approved nonposting test route before connecting. Offline account validation prevented an isolated NetPlay session. Two local instances or two overlay clients cannot prove NetPlay.

## What the mode owner and developers must decide

| Integration | Existing facility | Required decision or change |
| --- | --- | --- |
| Rio graphics | Texture Pack Manager | Approve the reviewed fixed slot code in a dedicated mode. Check the actual code list, the two model fixes and missing-pack behavior. No forked client is distributed. |
| File start without Stars | Numeric HUD and Fast Reset | Confirm the mode permits the start and that game reporting is appropriate. |
| File start with Stars | The payload carries the requested flags | Correct the application step in the official Boot To Match source. Regenerate the client template and verify actual bonuses. Changing the reported flag alone would misrepresent the game. |
| Native menus | Use Y for individual Stars | Confirm duplicate selection, model allocation, exact order, logos and captain restrictions. A separate pilot contract checks the live rows. |
| PRSH | [Official mode-linked club books](stock-book.md) and local Socket.IO state reads with direct HUD checks | No change for the optional label source. A built-in icon per draft pick or a public season leaderboard would need a shared league identity contract. Correct automatic final scores from the completed report. Check the hexadecimal suffix and HUD start policy separately. |
| Public results | Rio account and game tracking | Ask how the service treats loaded games, duplicate rows and transfers. Keep local league totals independent until the service contract is known. |

## Ordered work and stop conditions

| Order | Work | Pass | Stop |
| --- | --- | --- | --- |
| 1 | Verify import, trades, ordering and backup | 140 IDs survive a full simulation. Transfers preserve earlier team lines. Rehearsals leave standings unchanged. | Duplicated ID, stale link, missing series game or changed prior total |
| 2 | Rebuild both start methods on independent hosts | Same fingerprints. Menu install preserves the HUD. Damaged inputs cannot replace a valid install. | Any disagreement, invisible duplicates or overwritten unverified data |
| 3 | Exercise both sides, captain, field swaps and MVP offline | All 18 opening rows and settled models agree. The final IDs and result reconcile. Check all 54 native characters. | Wrong model key, crash, unexplained identity drift or a missing completed report |
| 4 | Test the exact authorized mode | Mode owner confirms code set, start rules and nonposting path. Verify legal Star effects and duplicate captains in game. | No authorization, missing model fixes, wrong bonus, unexpected submission risk or conflicting code |
| 5 | Test Windows and a second host | Install from clean profiles. Run nine innings in sync. Check both home orientations, a field change, a legal pitcher change and the final result. | Desync, identity drift, incorrect score or two incompatible local reports |
| 6 | Rehearse the two broadcasts | Each player runs PRSH and OBS. Both label sets, score and final lines agree. A stale source clears. A commissioner can import the two records once. | Wrong name on either stream, stale label, missed opening or duplicate result |
| 7 | Pilot with the league | Confirm the actual draft, finished jerseys, stadium rights and score policy. Both streamers can complete setup without engineering help. | An unresolved previous stop condition or art that viewers cannot distinguish |

## Additional requests

**Stadium artwork.** Keep the drafted right separate from the underlying park. Test one cosmetic sign first. Confirm that a shared texture does not alter another park. Check day, night and camera views. The current builder handles players only.

**New stadiums and obstacles.** A new park needs assets, a selection ID, loaders, collision, camera, AI, reporting and synchronized rules. Hiding a textured obstacle can leave invisible collision. Keep gameplay changes in a separately approved mode. Preserve the league’s Klaptrap and Noki rules.

**New players.** The model importer at `9a71ea6` supports a body on an existing skeleton. It accepts embedded glTF or glTF with its matching BIN. It rejects GLB. Require a report-only check and both model sizes. A new selectable character needs its own roster, skeleton, animation, gear, stats, compatibility and reporting work. It is independent of permanent league IDs.

## Source map

- USA decomp `c12146e512c4e32f0782a569fa01f911cda8635f` — `src/main/model/model.c` 3077, 3247–3282, 3371–3451 and 3609–3624. See `src/game/match_setup/match_transitions.c` 217 and the functions `setCaptainLocInRoster`, `setPortOfEachPlayer`, `fn_800471F4` and `transferStatsToInMemRoster`.
- Stadiums — `src/game/stadium/stadium_framework.c` 64–74, `src/game/stadium/sta_c5.c` and `include/main/file/assets.h` 51 onward.
- ProjectRio/client `047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf` — `GeckoCode.cpp` 79–110, `GeckoCodeConfig.cpp` 188–196, `PatchEngine.cpp` 221–228, `NetPlayServer.cpp` 789–879 and 2474–2526, `NetPlayClient.cpp` 1753–1824, `MSB_GenerateQuickMatchSetupGeckoCode.cpp` 18–23 and 541–609, `MSB_StatTracker.cpp` 306–325, 527–539, 682–695, 1894–1900 and 1938–1963.
- PRSH `535b3e2669c539cf453319915944834ef3392e0d` — `server/rio/provider.py` 407–486, `server/rio/apply.py` 218–247, `public/layout/lib/rio-data.js` 23–26 and 123–163. The reviewed pyrio revision is `16284ca2d8c6794af7ffedc074357a3fe523289c`.
- [Local setup](stock-setup.md), [broadcast checks](stock-overlay.md), [result checks](stock-report-contract.md) and [simulation scope](season-simulation.md).

## Reproduce the private checks

Use the clean USA revision 0 image. Use a disposable profile. Set the mode to No Game Mode. Use a local human against the CPU. Keep the output outside the checkout.

1. Follow [the Season 2 setup](season-two.md). Put the two DK picks in center and at third. Keep their player IDs and batting rows. Make a new export. Save its matchup file.
2. Record one game with no personal code or pack. Repeat with the 65-line code and its matching pack. Use the same starting file. Exchange center and third once between pitches. Do not change any other field assignments. Save three decoded HUD updates. Keep the update before the change, the next pitch and its resolution.
3. Run the following command from the app directory. Use the report and HUDs from the same game. The check compares the first named contact of each play to the expected roster row. It reports the batter counters separately. A nonzero difference needs investigation.

```sh
node selftest/fielding-control.mjs Matchup.json decoded.report.json before.json pitch.json after.json
```

4. For a batting-order test, give the two copies identical hands and remove both captain flags. Assign another eligible captain. Start 381 at pitcher and 382 at catcher. Save two independent practice books. Exchange only the batting slots in the second book. Add `--reverse-dks` before the directory argument of `selftest/season-two-game.mjs` for that book. Rebuild both packs. Require 381 to receive all three opening pitches in both games. Require 382 to receive zero.
5. Set `PRACTICE_SERIES` to a directory with three distinct private export inputs. Name them `1.json`, `2.json` and `3.json`. Set `STOCK_ISO` to the disc path. Run `cargo test --locked --release -- --ignored consecutive_private_installs`. This checks three installs in one temporary profile. It checks the selected pack and the code. It does not run the emulator.
