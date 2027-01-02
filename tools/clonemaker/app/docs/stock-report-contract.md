# Check a stock Rio result

Use this procedure with Project Rio 2.3.0, 2.3.1 or 2.3.2. All files of one game must come from the version in the confirmed lineup. Keep all files private. Confirm an approved nonposting test mode before play. Rio can send both account IDs after the first event of a tagged human game. PRSH can request stats for both names. Assign one pad per participant.

## Before the game

1. Confirm the nine active players on each side in batting order. Save each player ID with the club ID, actual side and roster slot. Keep the reserve out of the file.
2. Match the exact Rio names and controller ports. Port 0 identifies Player 1. Player 1 can play Away or Home. The host does not determine the side.
3. Check the approved mode ID, stadium and nine innings. For an untagged rehearsal, use mode ID `-1`. Keep the rehearsal out of the standings.
4. Compare the starting HUD and the pack with the same confirmed matchup. Keep the pack hash and the HUD hash or menu lineup hash together. Compare each hash with its counterpart on the other computer. Stop if a file changed or if two identical players could have exchanged slots.
5. Use Rio 2.3.2 if a Fast Reset lineup has Superstars. Front Office stops the export for older versions. The bonus after a Fast Reset is not tested in a game yet, so check it before the first pitch. Keep the planned lineup. Do not clear a required Star to make the export pass.

## Capture the start

There are two ways, and they check different things. A **streamer** watches the Rio folder before the first pitch. The **organizer** can link a saved opening file in a practice game. A saved file does not test the watcher.

On each streaming computer select **Open matchup… → Capture opening… → Watch first pitch…**. For local practice only, an organizer who plays from the schedule can instead select **Link live game… → Watch first pitch…**. Choose the Rio user folder before the first pitch. Wait for verification. Front Office compares the complete installed texture set with the confirmed hash. It checks either the starting HUD or the menu lineup. Check the active pack order in Rio separately.

The watcher waits up to 15 minutes. It accepts a new game ID at event `0a`. Rio creates that event on the first pitch or pickoff. See `MSB_StatTracker.cpp` lines 306–325. The watch rejects a later event. It ignores the game that was in the decoded file when you started the watch. Use **Stop watching** to cancel.

Require `Loaded from HUD = 1` for Fast Reset. Require `0` for the menu pilot and for a Quick Match. A Quick Match has no pack to verify. See [Quick Match](rio-rosters.md#copies-of-a-character) for copies of a character. Check the initial batter, pitcher, both captains, all field positions, hands, Stars, settings, ports and logos. Compare the ID with the opponent. From the schedule, confirm **Link game** only after the comparison. A receiver saves the checked opening automatically on that device. Reopen the same matchup to resume. One opening can be saved at a time. Use **Game aborted** only if the game stopped before completion. An abort or practice reset discards that Rio game ID in this copy of the season. Keep the original backup if you need to review it.

Only an offline Fast Reset rehearsal can import a finished result without this link. A rehearsal cannot change the standings or player totals.

## Return the two records

1. Keep the last decoded HUD and the matching decoded report on each device. Do this before the next game. Each participant opens the same matchup. Select **Save result for organizer…**. Select your actual side and choose the Rio user folder.
2. Give the saved JSON file to the organizer in private. The file includes the opening and final roster checks, display names, score, selected stats, play locations, scores before each event and pitch markers. It excludes the artwork, account credentials and other report fields. The file has no sender authentication. Check the source of each file.
3. In **Schedule** select **Compare both results…**. Select both files at once. A single human against a CPU uses **Use practice result…**. The app checks one file per human side. The two selected records must match except for the side. Stop if a check fails. Keep the original files on both devices. Investigate all differences before recording the result.
4. An official Fast Reset game needs the full opening from both sides. Front Office does not record it from one report, a resumed start or an older result file. Review pitching, field changes and fatigue exceptions with both participants. Check the final score. Select **Record result** or **Save rehearsal**. Make a backup. Each participant can then select **Forget opening**.
5. If the league counts the game in Stream Helper, follow [Count an official Fast Reset game](fast-reset-credit.md).

For local practice only, the organizer can use **Import result…** with the original decoded files after linking the opening. Treat this as local evidence. It cannot establish that two streamers agreed. Do not substitute it for two reports from separate computers during validation.

## Check the result

Use the final `HudFiles/decoded.hud.json` and the decoded report from `StatFiles`. Save the HUD before the next game overwrites it.

- Match the final GameID on both files. Read it as a lowercase hexadecimal string, even when it contains only digits. Rio assigns a new ID at game start. A guest can show a temporary ID until the host ID arrives. Stop if the opening IDs differ. Do not relabel an opening after the host ID arrives.
- Check the mode, innings, stadium, competitors and ports. Stop if the files disagree. For a CPU file start with Player 1 on port 0, the input can use CPU port 4 or 5. The output must use 5.
- Reject a quitter, missing events or a stale HUD. Match the final event number with suffix `b`. A `b` frame alone does not prove completion. Check the completed report.
- Compare the HUD score with the last event. Both show the score before that play. Use the final report score. See the [walk-off test](stock-book.md). Stop on a difference unless a last-play RBI count accounts for a home walk-off. The game counts every run on a play as an RBI, also on an error, a wild pitch or a walk. The one exception is a double play: its RBI count is zero (`postPlayTrackStats` in `play_result_tracking.c` of the game source). If the winning run scores on a double play, Front Office therefore refuses the result. This has not happened in a test. Keep both files and let the commissioner decide.
- Check all 18 roster rows. Team is the string `"0"` for Away and `"1"` for Home. Match each numeric RosterID from 0 through 8. Check character, hands, captain and Superstar. Fielding position can change during play.
- Assign each line to the confirmed player ID and game-time club. Keep the original score and pitch counts. Count the same Rio game only once. Never use a current club list to reconstruct an old lineup after a trade.

Released Rio versions do not record league player IDs. These checks cannot authenticate a file or distinguish an exchange of otherwise identical rows. Stop if the confirmed lineup or its link to the game is uncertain.

## Evidence and limits

**What changed in the files after 2.3.0.** We compared Rio's code and played no game. Front Office does not read the new fields.

| Version | HUD | Report |
| --- | --- | --- |
| 2.3.1 | No change | `Gecko Code Versions`, `Code Hash`, `Game Hash` |
| 2.3.2 | `Away CPU Level`, `Home CPU Level` | The same two |

The names, types and order of all other fields are the same. See [`MSB_StatTracker.cpp` in 2.3.2](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1083-L1127).

The tests below used Rio 2.3.0.

The Summit rehearsal package matched the generated nine-inning HUD and its recorded SHA-256. A synthetic season with new UUIDs produced the same HUD. This tests serialization only. It does not establish ownership of a result.

In the local field-swap rehearsal, the recorder read Star indicators at roster offset 5. The decoded HUD showed no active Stars. The nine-inning rehearsal also had three requested Stars and none in the live HUD. Do not infer a stat bonus from the indicator.

- Rio `047575e5`, `MSB_GenerateQuickMatchSetupGeckoCode.cpp` lines 580–601 writes the request by batting slot. `MSB_StatTracker.cpp` lines 682–694 reads the separate Star table.
- Gecko `8200260b`, `Boot To Match.c` line 354 sets the roster indicator. The game menu sets the Star table and applies the stat bonuses in `orderchange.c` lines 92–110 of the game source at `c12146e51`.
- Rio `MSB_HUDStateLoader.cpp` lines 263–279 treats ports 4 and 5 as CPU ports. The game function `setPortOfEachPlayer` in `mb_subfunc.c` lines 1407–1417 assigns CPU port 5 when the human uses port 0.
- Rio `MSB_StatTracker.cpp` lines 517–539 writes a post-play HUD. Lines 598–617 write reports. Lines 1930–1962 assign the final host ID. Lines 2078–2088 describe quit files and normal report generation after a quit.
