# Native Windows test

Use a fresh local folder. Extract the complete Windows x64 archive. Keep all four files together. Use a private test profile. Do not use a live game or a real season.

1. Check the ZIP with `Get-FileHash -Algorithm SHA256`. Compare it with `Verification/SHA256SUMS`.
2. Confirm WebView2 is available. Stop on a security policy block. Use a machine approved for local test builds.
3. Close the app. Open PowerShell in the extracted folder. Run this optional desktop check without a disc. It uses a temporary directory. Keep `MSSB_SHOT_CMD` unset.

```powershell
if ($env:MSSB_SHOT_CMD) { throw "Use a test session without a screenshot command." }
$log = Join-Path $env:TEMP ("league-" + [guid]::NewGuid().ToString() + ".log")
$process = Start-Process -FilePath ".\MSSB-Clone-Maker.exe" -ArgumentList "--selftest --log `"$log`"" -Wait -PassThru
if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log }
if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $log)) { throw "Desktop test did not pass." }
```

4. Require exit code 0 and a passing log. Record the OS version, app checksum, WebView2 version and display scale. Repeat the UI check at the streamer’s normal resolution and scaling.
5. Open the app normally. Select **Front Office**. Restore the simulated season. Check 14 clubs, 140 players and T6P2’s two clubs. Make a backup. Restore a second copy. Confirm that the first copy stays unchanged.
6. Open a practice matchup. Use an original design transfer. Verify local filenames and both full hashes against an independent build. Use a local disk. A redirected folder or network share can fail validation. Back up the Rio profile before using **Verify and install…**. Keep Rio closed during installation.
7. Start the local PRSH watcher. Check the selected Rio user folder. Verify that a normal file update on Windows triggers the opening check and the overlay. Require a real WebView2 window and a visible OBS Browser Source. Follow the [local URL setup](stock-overlay.md). Check the pitcher number on the first pitch after a change. Stop the feed. Verify that the old URL stops working.
8. Continue with the [two-streamer checklist](pilot-checklist.md) only after mode approval and privacy confirmation. Keep the Linux peer and Windows host on the agreed builds. Record both machines’ evidence separately.
