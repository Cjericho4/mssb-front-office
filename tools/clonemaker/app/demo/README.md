# Front Office offline demo

Open `Front-Office-Demo.html` in a browser. Only the HTML file is needed. Use a browser that runs JavaScript. A mail or file preview can disable the controls.

1. Select Cedar. Change the batting slot and field position. Trade for Beacon. Compare the shirt, player ID and batting line.
2. Select **Both streams**. Check both starting files. Select each active DK. Compare the batter and pitcher on both screens. Try a stale Harbor file. Confirm that the names disappear. Restore the copy and check Harbor again.
3. Select **Pilot plan**. Test the Superstar rule. Switch between the four published DK records. Compare the two local practice games before and after a trade. Select **Reset** to start again.

The demo uses sample season data. The editable lineups and shirts use illustrative season totals. The Pilot plan tab shows four published Season 2 records. The separate practice panel gives the local CPU result for that player. See the [roster source and assumptions](../docs/season-two.md). It also contains two separate tables from recorded offline CPU games. It uses the five test aliases. The file compares two generated HUD objects. The mock feeds use the same label functions as the live page. They use a simulated current batter and pitcher. It does not run Rio, connect to PRSH, verify artwork, send data or store changes.

## Build and check

Run these commands in this folder with Node 22 or later. Set CHROME_PATH to your local Chromium executable. The WebKit check requires macOS.

```
npm ci
npm run build
npm test
swift webkit.swift
```

The test checks four viewport widths with networking disabled. It checks trades, player IDs, reserve changes, undo, field and batting changes, file comparison, stale copy recovery, Superstar blocking and reset.

Run `npm run test:cards` separately. Close Stream Helper first. This test needs local port 5260. It runs a simulated scoreboard and checks the local Browser Source with six combinations of duplicate players. It uses synthetic data. It does not run Rio, PRSH or OBS.

Run `npm run test:two-feeds` to check two streams at the same time. Each one has its own simulated Stream Helper, label feed and game on free local ports. The test sends stale reports, freezes a game for 90 seconds, drops the connection and restarts each service. The other stream must not change. It does not run Rio, PRSH or OBS.

Run `npm run test:desk` to check the desktop interface in a temporary Chromium profile. It serves local assets from a test origin and mocks the native dialogs and commands. It exercises CSV import, lineup editing, local storage, restore, duplicate warnings, link and abort, both start methods, transfer, installation requests and OBS start and stop requests. It also produces two synthetic result files for each start method. The check rejects repeated sides and records one result. Use the Rust tests to check actual file operations.

For the optional five-player receiver test, point `MSSB_SAMPLE` to a private folder with the exact practice `Matchup.json`, the scored `five9.season.json` and the generated `away.json` receipt. See `desk.test.mjs` for the fixture requirements. Do not check these files into the repository.

To verify a full season in the desktop interface, set `MSSB_FULL_SEASON` to the absolute path of the [simulated backup](../docs/season-simulation.md) before running `npm run test:desk`.

To verify the four practice backups, set `MSSB_REHEARSALS` to the private Guide folder. Run the interface test. Check that each result keeps all 18 players and that the official stats stay empty.

For the optional export checks, set `PRSH_BOOK_INPUT` and `FINAL_SCORE_INPUT` to new temporary JSON paths. The final check also needs `MSSB_SAMPLE`. Run the interface test. Then set `PRSH_BOOK_OUTPUT` and `FINAL_SCORE_OUTPUT` to new ZIP and HTML paths. From the app folder, run `cargo test --locked --release export_stream_book_fixture -- --ignored` and `cargo test --locked --release export_final_score_fixture -- --ignored`. Keep local fixtures out of version control.

Use the same `MSSB_SAMPLE` for the native label check. Close Stream Helper first. Install the demo dependencies. From the app directory run `cargo test --locked --release browser_on_replayed_opening -- --ignored --nocapture`. The test uses a temporary Rio folder. It runs the real Rust server on loopback with a simulated Scoreboard 1 on 5260. Chromium checks the recorded opening. Then it checks two simulated pitcher changes, a lagging position map, a partial write and a final file. The test does not run OBS or write to the input folder.

Set `MSSB_HISTORY` to the [historical practice folder](../docs/season-two.md) to check the 140 player IDs, saved hands, stadium rights and generated schedule. The test imports the historical CSV and restores the practice backup. It expects no season statistics in the empty copy.
