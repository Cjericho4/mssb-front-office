# Rehearse a trade between the same two clubs

Use these private practice files to test a change of club. Both clubs have a duplicate pair or more. Every DK has native ID 2. The examples use original translucent test layers.

| Player | First game | Practice rematch | Key in the two games |
| --- | --- | --- | --- |
| Cedar 24 | Summit, batting first, left field | Harbor, batting seventh, right field | `10` → `1f` |
| Beacon 19 | Harbor, batting second, catcher | Summit, batting fourth, center field | `1a` → `13` |

The short hexadecimal key selects the active texture. It is valid only for one confirmed lineup. The full player ID remains the same. The trade moves the personal layer with each player. It changes the club layer. The original result keeps the original owners.

1. Restore `Five-DK-Rehearsal.season.json`. Inspect the first game and both IDs.
2. Open `Five-DK.designs.json` as a received matchup. Review all 18 assignments. Use the [setup guide](stock-setup.md) before installing.
3. Repeat with `After-Trade.designs.json`. Compare the same two players and the new clubs. The second exercise starts a separate practice series. It does not use the first rehearsal as a league result.
4. To practice scoring a transfer, use `Simulation.season.json`. In **Season stats**, select T6P2. Check the six games before the trade and 33 games after it. These are synthetic results. Offline practices must leave official totals empty.

## Check the rematch

Restore `Trade-Rehearsal.season.json` as a copy. Open each played game. Confirm that neither practice adds to the official standings.

| Pick | First game | Rematch |
| --- | --- | --- |
| Cedar 24 | Summit, 4 hits in 7 at bats | Harbor, 3 hits in 4 at bats, 34 relief pitches |
| Beacon 19 | Harbor, 2 hits in 4 at bats | Summit, 5 hits in 5 at bats |

The recorded games used fixed lineups. Edits to the opening demo screen do not change these results. See [the delayed fielding update](pitcher-sync.md).

## Repeat the export with a private disc

From `tools/clonemaker/app`, use Node 22 or later. Set `SAMPLES` to the folder with the original five-DK backup and designs. Create an empty private working directory. The last path in `PRACTICE_OUTPUT` must not exist.

```sh
export STOCK_ISO="/path/to/your/clean-USA-revision-0.iso"
export SAMPLES="/path/to/private/Guide"
export WORK="/path/to/empty-working-folder"
node selftest/stock-trade.mjs "$SAMPLES" "$WORK"
export PRACTICE_INPUT="$WORK/trade.input.json"
export PRACTICE_OUTPUT="$WORK/export"
cargo test --locked --release duplicate_practice_export -- --ignored --nocapture
node selftest/stock-trade.mjs "$SAMPLES" "$WORK" "$PRACTICE_OUTPUT"
```

The export test requires two or more DK players per club. It checks each club layer, rejects a repeated personal layer and verifies the local installation in a temporary profile. It leaves the exported files in the private working directory. Do not upload the compiled pack.

Use the same inputs with a matching local recording to test result credit. Supply the directory with `event_0a/decoded.hud.json`, `HudFiles/decoded.hud.json` and the one completed decoded report under `StatFiles/MarioSuperstarBaseball`.

```sh
node selftest/stock-trade.mjs "$SAMPLES" "$WORK" "$PRACTICE_OUTPUT" /path/to/recording
```

Require two different live game IDs. Require the same 18 player IDs, two transfers, correct ownership at game time and rejection of a repeated receipt. Require the original game to remain unchanged. Rebuilding the example creates fresh start IDs. A new file is not an original game record.
