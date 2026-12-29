# Use the official Stream Helper tools

Keep three files separate. The PRSH book identifies human owners and clubs. The matchup assigns individual picks to the game. The completed Rio report gives the final score. The external label source reads live data. It does not write to the scoreboard.

## Share the league book once

1. Enter the exact Rio username for each manager in **Clubs → Club details**. Set each club code and colors. Lock the draft. A reserve or a duplicate character needs no Rio account.
2. Select **Clubs → Stream Helper book…**. Enter the **mode name** as Stream Helper shows it. Use the numeric mode ID separately at game setup. Do not assume a season title or mode name establishes that ID.
3. Review the name of the book, the public usernames and all badges. The app draws each badge from its code and colors. It exports the Rio username as the tag. The club code fills the league sponsor prefix. Check this choice with sponsors and both streamers.
4. Confirm sharing. Select **Save PRSH book…**. Give both players the same `.prsh-book.zip`. Do not extract the file. This archive contains no athlete data, season IDs, trades, results, private overlays or account credentials.
5. In each official PRSH installation, back up existing books. Use **Address Book → Import book** once. Check each manager. Check the exact mode link and the manual statistics tag. A manual tag can take priority over the game mode.
6. Reverse both seating assignments. Check both badges. Test a different mode. The league logos must disappear there. Names and prefixes can still appear outside the mode if no main record exists. Keep a main record when needed.

A reimport creates another book. The oldest linked book takes priority. Review existing links before an update. Unlink the older book from this mode if the owner wants to switch. Do not delete their book. A player trade does not usually change a manager’s badge.

## Separate live play from the final

Use the [live label instructions](stock-overlay.md). Labels describe the latest reported batter and pitcher. They cannot identify every camera shot. In a home-run scene the batter cursor can advance while the previous hitter remains visible.

1. Hide the live scoreboard and both player labels when the game ends. Do this immediately on a walk-off. The last HUD has the score from before the winning hit. Stream Helper 2.1.0 adds that run itself, so its board is right. Older versions kept the old score. "Final" can still disappear from the board: see [our fix](../../../../docs/rio/fixes/final-score-after-walkoff.md).
2. In Front Office, save the [private result](stock-report-contract.md). Check the score from the completed report with the other player. Select **Save OBS final…**. Store the file separately from the live source.
3. Use the saved HTML in a dedicated 880 × 130 local Browser Source. Refresh that source. Compare the graphic against the reports before showing the final scene. The page includes only the club names, codes, scores and a label. It has no script or external connection. It never writes to PRSH.
4. The organizer compares both files before recording one result. Reopen the graphic with **Schedule → View lineup → Save OBS final…**. The organizer has the actual score. Apply the ten-run cap only to the standings difference.

The local final graphic is an operator action. It cannot correct the PRSH live board. Stop if a required broadcast needs automatic correction or native postgame capture for an unsupported start.

## Evidence from official PRSH revision 535b3e2

**Book.** Two isolated profiles imported the same practice file. They reloaded two participants, their display tags and prefixes. Both displayed the exact source PNGs after the seating order changed. A different mode suppressed the badges. Another import created a new book. The older link kept priority. The sponsor test preserved the main record. A duplicate username in a separate test merged into the existing row. Front Office checks case-folded names before export.

- [Address book](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/participants.py) — lookup, mode ownership and ZIP version 2.
- [League logos](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/league_logos.py) — manual tag, feed mode and fallback tag.

**Walk-off, with the older revision named above.** A private Linux rehearsal ended with one RBI in the bottom of the ninth. The last decoded HUD and event 253 showed 14–14. The official completed report showed 14–15. A replay through the official watcher and state read returned 14–14 and both completion flags false. Front Office accepted 14–15 with the RBI evidence. A live label can persist until the idle timeout.

The [local capture watcher](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/postgame/watch.py) skips a HUD start. The [stat-file reader](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/postgame/files.py) also filters filenames with a digits-only rule. The observed suffix `dab96e668f150` contains hexadecimal letters. The file search found no candidate. Direct loading rejected this HUD start. Keep both the filename and the start flag intact.

## Proposed upstream checks

- For PRSH, accept the client’s hexadecimal filename convention. Verify the internal game ID. Treat digit-only hexadecimal IDs as strings. Test with and without letters. Keep validation for quit, stale and conflicting records.
- A fresh scheduled start and an interrupted game can share the same HUD flag. Ask Rio to expose trusted start provenance if PRSH needs to distinguish them. Ask the PRSH maintainers which starts should count. Never clear the flag to admit a game.
- After a confirmed finish, reconcile the final local report with the active board. Require the same game ID, participants and valid completion. Update the score and completion flags together. Ignore partial reports. Recheck a walk-off, a normal finish, extra innings and a quit. Keep a file-only replay separate from live scoring.

These are recommendations. No change to either upstream application is included.
