# Use the Season 2 practice files

Start with a copy of the practice season. Do not use this copy to record a new season.

1. Select **Front Office → Restore backup…**. Select `Season-2-Practice.season.json`. Select **Restore copy**.
2. Check **Clubs**. The first club has DK 381 and DK 382. Look for DK 361 and DK 363 on the Swingers. Select a player to inspect the full Front Office ID. Both clubs use DK Jungle.
3. Open **Schedule**. Check the first game. The 273 scheduled games are examples. The four DK players use native character 2.
4. To inspect the already confirmed game, restore `Season-2-Matchup.season.json` separately. Select **View lineup** for the first game. Use **Open matchup…** with `Season-2-Matchup.designs.json` to check the matching design file. Use the [setup guide](stock-setup.md) before installing anything.
5. Use the CSV file to practice a draft import. Select **+ New season → Import draft CSV…**. Select `Season-2-rosters.csv`. Compare the player IDs after import. These rows have assigned IDs. The CSV creates new clubs. It does not restore a schedule or local art.

Keep the original files together. The season backup stores the schedule and the roster. The separate design file carries four personal test patterns and two club patterns. It does not install the required code or add those patterns to the organizer’s artwork library.

## Read the local practice result

Restore `Season-2-Rehearsal.season.json` as a copy. Check Game 1. The final was Wishlist Bobo’s Big Tower 13, Swingers 10. The player numbers and roles are for the local game. The public team data and standings do not change.

| League ID | Start | Hits / AB | HR | RBI | Pitches |
| --- | --- | ---: | ---: | ---: | ---: |
| DK 381 | Home pitcher | 3 / 5 | 1 | 4 | 87 |
| DK 382 | Home catcher and captain | 3 / 5 | 1 | 2 | 0 |
| DK 361 | Away pitcher | 2 / 5 | 0 | 4 | 42 |
| DK 363 | Away first base and captain | 3 / 5 | 1 | 3 | 0 |

Use the same four numbers in the offline commissioner demo. Compare the total on the published roster with the single practice line below it. Use the saved ID map for this backup.

## What comes from the league

The [league roster page](https://mariobaseball.tv/teams/Roster) and its [public team data](https://mariobaseball.tv/api/data/teams-stats) supplied this snapshot on 22 December 2026. The [Season 2 draft video](https://www.youtube.com/watch?v=AujDrTGJlxQ) identifies the league site. The records have February 2026 creation dates. The list can include later roster changes. It does not prove the auction results on draft day.

The converter checks all ten named character fields against the club’s roster list. It requires 14 clubs, 140 different website character IDs and consistent club ownership. It uses the native character name in `originalName`. It omits account names, logos, website nicknames and historical results.

| Published club | Website ID | Example number | Published hits / at bats | Native ID |
| --- | ---: | ---: | ---: | ---: |
| Wishlist Bobo’s Big Tower | 381 | 81 | 164 / 265 | 2 |
| Wishlist Bobo’s Big Tower | 382 | 82 | 133 / 257 | 2 |
| Swingers | 361 | 61 | 90 / 224 | 2 |
| Swingers | 363 | 63 | 73 / 218 | 2 |

These totals describe the website snapshot. They are separate from the new practice run. The four records establish that the league site can distinguish those copies. They do not establish how Rio, the league site or a human scorer resolved the copies. They do not establish whether the website keeps the same ID through a trade.

## Which choices are examples

- Use the published club order only within each list of ten. Treat the tenth player as the reserve. Assign the first nine field positions in batting order. Choose the last active copy of the first eligible captain character. These are practice assignments.
- Use the six published pitching hands. Set other throwing hands and all batting hands to right for this example. Keep `Bowser(R)` as a label. Map it to native Bowser. No Captain-Locked Bowser designation is inferred.
- Shorten Donkey Kong Jungle to DK Jungle. Use Peach Garden for Peach Gardens. Preserve the Flex right. Use Mario Stadium as an example Wild Card selection. The source does not identify the locked park.
- Use sample abbreviations, colors, schedule, controller ports, logos and shirt numbers. The example uses the last two digits of the website ID. On a collision it takes the next unused number for that club. A shirt number cannot identify a player.
- The first rehearsal uses `Local1` and `CPU`. The four number patterns test composition. They do not represent approved artwork or guarantee readable numbers at camera distance.

## Keep league identity across a trade

Use `Season-2-ids.csv` as a private reference. The pair of season and website `characterId` identifies a published record. The `deskPlayerId` column gives the permanent local UUID. The `leagueClubId` column records the club at capture. Never use the current club or batting slot as the permanent key. Refer to the [architecture review](league-review.md) for the per-game binding.

Execute a trade in the season. Keep the same UUID. Retain earlier batting lines under the earlier club. Choose the new club layer for the next matchup. Bind the active nine to their new batting rows. Rebuild the pack and verify both computers.

For January, request a stable ID for each auction pick and a roster export. Ask whether the league preserves that ID across a trade. Ask how it records a game when two identical players have the same throwing hand. Record the link once. If the website issues a new ID, keep the dated old link for earlier games. Require confirmation before joining ambiguous rows. Do not send updates to the league service.

## Repeat the local check

Use Node 22 or later. Start in `tools/clonemaker/app`. Save the public JSON in a private working folder. Make an empty output folder. Run these commands once for a fresh rehearsal.

```sh
node selftest/season-two.mjs /path/to/teams-stats.json /path/to/empty-folder
node selftest/season-two-game.mjs /path/to/empty-folder
```

Each fresh conversion issues new local UUIDs. Preserve the CSV and backup together. Never regenerate this map to update a live league. Keep all practice exports out of version control.

The second command writes `season2.input.json` for an offline pack test. Select your own disc and a new output path. Follow the [private export precautions](practice-trade.md).

```sh
export STOCK_ISO="/path/to/your/clean-USA-revision-0.iso"
export PRACTICE_INPUT="/path/to/empty-folder/season2.input.json"
export PRACTICE_OUTPUT="/path/to/empty-folder/export"
cargo test --locked --release duplicate_practice_export -- --ignored --nocapture
node selftest/season-two-game.mjs /path/to/empty-folder "$PRACTICE_OUTPUT"
```

The last command creates the confirmed season and original design files. Add a private recording directory as the third argument to verify the opening, completed HUD and final report. Require 18 distinct credits. Reject a duplicate receipt. Keep standings and season totals empty.
