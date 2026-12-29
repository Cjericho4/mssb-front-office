# Keep the right pitcher on screen

## What failed

In the fourth offline lineup test, the reader accepted 94 HUD writes through event `46b`. At `47a`, **Pitcher Roster Loc** and the roster row with **Fielding Position** equal to **P** differed. The first label test stopped at that check. It did not feed `47a` to Stream Helper. The game continued. A separate replay showed that a label built from the positions alone could name the previous pitcher.

The two sources describe different times in the same play. A one-pitch delay can put the wrong name on the stream even if the clubs have no duplicates. Two copies of the same character can hide the error.

## A change before a pickoff

The post-trade rehearsal changed the Away pitcher from row 2 to Cedar at row 6. The roster still showed Cedar in right field. Both local clients showed Cedar on the Front Office labels. A board that uses only field positions could still show the previous pitcher.

| Event | Direct row | Field diagram | Report |
| --- | ---: | ---: | --- |
| 110 | 2 | 2 | Pitch present |
| 111a and 111b | 6 | 2 | No pitch object for 111 |
| 112a | 6 | 2 | Pitch present for 112 |
| 112b | 6 | 6 | Same play |

The lag lasted about 18 seconds. The next change at 193a showed Jetty in the direct slot about 4.8 seconds before the diagram agreed. Use the [Rio event branches](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L332-L355) to review this case. A thrown pitch calls `evaluateFielders`. A pickoff goes to runner monitoring without that call. The report for 111 is consistent with that path. It has no dedicated pickoff flag. Do not repair this with a fixed delay.

Check the first event on which a pitcher appears. Count only events with a pitch object as pitches. Compare the total with the individual line. In this case Cedar entered on 111. The game credited him with 34 pitches.

## Source review

1. Project Rio 2.3.0 records the [event state](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L237-L240). It writes the [first HUD for the pitch](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L312-L338) before it evaluates the fielders. The [HUD writer](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L1482-L1515) reads the direct pitcher slot from the event. It reads field positions from a different table.
2. The Stream Helper [watcher](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/hud_watcher.py#L220-L234) and [pyrio](https://github.com/matt-gree/pyrio/blob/16284ca2d8c6794af7ffedc074357a3fe523289c/stat_file_parser.py#L1933-L1942) can read the direct slot. The [provider](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/provider.py#L464-L488) derives the pitcher from the field positions. Scoreboard 1 alone cannot distinguish the two snapshots at this point.
3. No client or game patch is necessary for the optional Front Office labels. The app reads the official local HUD and the label page reads the normal Stream Helper board. The built-in Stream Helper display can still show the old position.

## Local behavior

Use [one local source per streamer](stock-overlay.md). At each refresh, the app checks the HUD and confirmed lineup. Check all 18 roster slots, both players, hands, captain choices, Superstar flags and start settings. Reject an invalid position map. Read the HUD again to detect a partial write. Stop showing labels when a matching report appears.

The page compares the game, inning, half, scores, batter and the position table’s pitcher with Scoreboard 1. A mismatch clears both names. When the inputs agree, use the **direct** Rio slot for the current pitcher. Use the verified batting row to find the name and shirt number. Never use the position table to replace the direct pitcher. Do not display other field positions during a transition. Do not change the scoreboard or credit a stat from this display.

Stock Stream Helper derives its pitcher from the position map. Our Stream Helper fork uses Rio's direct slot and leaves all nine fielding positions blank until the map agrees. The page accepts both. With a full map, the board and Rio's map must name the same row. With a blank map, the board and the direct slot must name the same row. A partly blank map or a blank batting side clears both names.

The two files and broadcast updates are asynchronous. Allow time for the next update. No read can establish what the camera shows in a replay. A hung feed can preserve an unchanged board until the timeout. Hide the source at a pause or the end of play.

## If a built-in correction is required

- For Rio, separate position sampling from pitch accounting in [evaluateFielders](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.h#L1151-L1170). Sample positions before HUD serialization. Count a pitch once when the game records it. Do not call the counting routine twice.
- For Stream Helper, derive the active pitcher's index, character and throwing hand from the validated direct slot. Keep the field diagram separate until its positions agree. Reject an invalid slot. Keep an explicit indication when the diagram lags.
- Test both halves, both seat orders, pickoffs, two identical characters, a changed pitcher and a nonpitcher swap. Compare the first and second HUD writes. Compare pitch counts and the final report. Reject a fix if any credit changes, the same pitch counts twice or the previous player appears as the active pitcher.

These are proposed checks for the maintainers. No change has been submitted.
