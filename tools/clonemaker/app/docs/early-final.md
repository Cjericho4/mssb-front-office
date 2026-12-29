# Stream Helper can report an early finish

**Treat the game-over flag as a display hint.** Check the completed local Rio report before you record a result. Stop the broadcast pilot if a name disappears during live play. Do not force a label or change the live file.

## What happened

In offline test 06, controller 1 was Home. The Away side batted first. Both the opening and last Rio HUD gave `First Batting Team = 1`, `Home Port = 0`, `Away Port = 5` and `Mercy On = 0`. The game used nine innings. It ended after the top of the ninth at 13–39.

The two clients hid the names on the same four resolved plays. The first three came before the end. All five substitutions used the correct direct pitcher when the labels were visible.

| Event | Half | Away–Home | Outs before + new | Local labels |
| --- | --- | --- | --- | --- |
| 137b | Top 5 | 10–18 | 2 + 1 | Visible |
| 155b | Bottom 5 | 10–26 | 2 + 1 | Visible |
| 161b | Top 6 | 10–26 | 2 + 1 | Hidden early |
| 173b | Bottom 6 | 10–29 | 2 + 1 | Visible |
| 186b | Top 7 | 11–29 | 2 + 1 | Hidden early |
| 204b | Bottom 7 | 11–36 | 2 + 1 | Visible |
| 213b | Top 8 | 11–36 | 2 + 1 | Hidden early |
| 226b | Bottom 8 | 11–39 | 1 + 2 | Visible |
| 237b | Top 9 | 13–39 | 2 + 1 | Hidden at the finish |

Use game `fb329835edc64` in the private evidence. The trace records which frames showed the names. It does not store every intermediate game-over flag. A separate replay used 16 projected event rows and the actual HUD settings. The pinned parser returned true on exactly those four hidden events. The recorded terminal flags were `game_over = true` and `game_completed = false`.

## Why this happens

1. The [Rio 2.3.0 loader](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_HUDStateLoader.cpp#L587-L597) uses the original controller team for the first batter. For a fresh start at half 0 with P1 home, this gives 1. The [tracker](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L1983-L2015) reads that field. It assigns the Away batting port at half 0 and the Home batting port at half 1.
2. The [pyrio end check](https://github.com/matt-gree/pyrio/blob/16284ca2d8c6794af7ffedc074357a3fe523289c/stat_file_parser.py#L2054-L2088) uses the controller value as an Away or Home index. For this setup, it reverses the expected halves. It also applies a fixed ten-run limit without checking the mercy setting.
3. In decomp revision `c12146e51`, see `src/game/match_setup/match_main.c` line 149 and `match_flow.c` lines 1216–1294. The game uses the configured threshold. Zero disables the mercy check. The ten-run cap on reported league differential is a separate standings rule.
4. The [Stream Helper watcher](https://github.com/matt-gree/ProjectRioStreamHelper/blob/535b3e2669c539cf453319915944834ef3392e0d/server/rio/hud_watcher.py#L116-L145) passes the end decision to the board. Front Office respects this status. The result importer uses separate completed evidence. An absent walk-off run also requires the [final report check](stock-book.md).

## What to ask the maintainers

Confirm the meaning of each field on file starts, menu starts and restored games. Keep the controller index, batting half and scoreboard orientation separate. Check the effective mercy threshold in the selected mode. When the HUD cannot establish a finish, wait for matching completed evidence. A single tied frame cannot establish whether a walk-off run was omitted.

Require correct outcomes for both controller orders, mercy off, the approved mercy setting, a threshold reached in either half, skipped last half, a walk-off, a tied ninth and extra innings. Check that no live plate appearance vanishes because a team leads by ten. Confirm that a quit or stale report cannot finalize a new game.

No changes have been submitted to Rio, PRSH or pyrio. The optional Front Office labels can still disappear early with these parser versions. Use the [broadcast checklist](pilot-checklist.md) to block competition until the agreed display behavior passes on both streams.

## Repeat the synthetic check

Use an isolated copy of Stream Helper at `535b3e2` with its dependencies and pyrio at `16284ca`. Start in that Stream Helper directory. Point the command at the local test script from the Front Office source. Do not use real accounts or a running game.

```sh
PYTHONPATH=server/rio python3 -B /path/to/tools/clonemaker/app/selftest/mercy_check.py
```

The script calls the actual parser on 52 synthetic inputs. It checks both original controller orders and both mercy settings. The check assumes a ten-run threshold when mercy is on and extra innings after a tie. Four combinations are unreachable under those rules. Four more omit the winning run from the only available score. The script does not grade those eight against the game.

The pinned parser disagreed with 14 of the 44 remaining expectations. This is an intentional set of boundary cases. It cannot estimate how frequently a real broadcast will fail. Exit code zero reproduces the pinned behavior, including its discrepancies. A change from that baseline requires review. For a proposed correction, check the game expectations directly.
