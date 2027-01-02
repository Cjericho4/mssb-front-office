# Superstar selection in Rio 2.3.0 Fast Reset

**Rio 2.3.2 fixes this. We read it in the code and have not tested it in a game.** See [the fix](#the-fix-in-rio). Front Office allows Superstars in a Fast Reset lineup for 2.3.2 only. The rest of this page is about 2.3.0.

**On 2.3.0, stop the export if any active player requires Superstar.** Keep the confirmed lineup. Do not clear a selection or change a result to make it pass. Use Fast Reset for an all-off lineup only when the rules permit it. See [result checks](stock-report-contract.md).

## Evidence from the full9 rehearsal

The local run used Rio 2.3.0, no game mode (`TagSetID = -1`) and no NetPlay. The recorder enabled computer control. The input HUD requested three Superstars. Slots start at zero.

| Side | Roster slot | Character | Field position | Input | Roster byte +5 | Final HUD | Final report |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Away | 2 | DK | 2 | 1 | 1 | 0 | 0 |
| Away | 6 | Goomba | 1 | 1 | 1 | 0 | 0 |
| Home | 6 | DK | 2 | 1 | 1 | 0 | 0 |

All 18 character IDs, hands and captain flags matched the input in the final HUD. Both output files reported zero Superstars across all 18 rows. The game report recorded nine innings and `Loaded from HUD = 1`. The final HUD and report shared GameID `e487fa36872f0`. Rio assigns a new ID at game start. Star Skills stayed on.

Compare the private files in `mssb-league-evidence/runs/full9`. Use `hud.json`, `result.json`, `HudFiles/hud.json` and the raw report under `StatFiles/MarioSuperstarBaseball`. The recorder in `tools/run.py` checks byte +5 for `rosterMatches18`. That check cannot verify bonuses. The HUD proves what Rio recorded. It does not measure contact size or power. The separate live comparison in `tools/inject/ASTRA_STATUS.md` section 1a reported equal stats for the selected and plain DK. This review did not repeat that measurement.

## Where the selection stops

1. [ProjectRio/client 2.3.0](https://github.com/ProjectRio/client/tree/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core) reads the numeric HUD. In `MSB_HUDStateLoader.cpp`, `LoadStateFromHudJson` maps each flag to P1 or P2 by fielding position. P1 can play either side.
2. `GeckoCodeConfig.cpp` calls `MSB_GenerateQuickMatchSetupGeckoCode`. In [BuildPayload](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp#L541-L609), a complete batting order enables `CFG_APPLY_ORDER`. The builder maps positions to natural batting slots. It fills `CFG_ORDER_SUPERSTAR` at payload offset 179. The earlier position array at offset 60 does not drive the game.
3. The client embeds the compiled [Boot To Match.c](https://github.com/ProjectRio/gecko/blob/8200260b0993bcbc111c6eebda2fcf2a3b083a98/Gecko%20Codes/Global/Boot%20To%20Match.c#L280-L358) from ProjectRio/gecko `8200260` with CGecko `70ae670`. During loading, `TestBoot_ApplyGameState` repeatedly sets both hands and copies `orderSuperstar_P1P2` into `stats.UnusedBytes[0]` at roster offset +5. It never runs the menu step that applies the selection.
4. In the USA decompilation `c12146e51`, see `src/main/team_management/orderchange.c` lines 71–133. The menu calls `transferStatsToInMemRoster` for the current cursor. It checks eligibility, toggles `Static_Stats_Tables.charIsStarred[team][slot]`, updates a menu copy and applies 12 attribute bonuses. It adds two points to each of the four stat bars, up to ten points per bar. Turning a Star off reloads the stock row.
5. [StatTracker::logDefensiveStats](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_StatTracker.cpp#L682-L695) reads the 18 flags at `0x8035323B` by controller team and roster slot. Rio maps these to Away and Home for both outputs. Changing only the tracker would misreport play.

## The fix in Rio

Rio changed the Boot To Match code in client commit `695dfb4f15`, which is in 2.3.1 and 2.3.2. We disassembled the code inside both.

- The client still writes the flags to the same place ([line 667](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp#L648-L670)).
- For each of the 18 players, the new code compares the wanted flag with the Star table at `0x8035323B`. Rio's tracker reads the same table.
- If they differ, it calls the menu's own function, `transferStatsToInMemRoster` at `0x800426DC` ([line 179](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp#L179)). The first call loads the normal stats. A second call adds the bonus if the player is a Star. Repeating this cannot add the bonus twice.
- It unlocks the character for the call and then puts the lock, the cursor and both hands back.

**Not tested:** a game on 2.3.1 or 2.3.2. Nobody here has compared the bonuses with a menu start, or tried it in NetPlay. Front Office checks the Star flags in the opening HUD and refuses a game without them. That does not prove the bonuses. Before league use, run the checks at the end of this page.

## Existing options

No setting in 2.3.0 applies an arbitrary subset during Fast Reset. Star Skills controls a match rule. Team Stars and Star Chance control game state. [Auto Superstar](https://github.com/ProjectRio/gecko/blob/8200260b0993bcbc111c6eebda2fcf2a3b083a98/docs/auto_superstar.md) requests all 18 players through team management. Instant Randoms selects all or none. Hybrid Star Mode limits the bonuses for active Superstars. No live mode catalog or private mode configuration was tested.

For a menu start, check eligibility, duplicate captains and batting slots separately. Do not assume that a menu start reproduces the locked HUD lineup.

## Controlled menu tests

Use the ordinary lineup menu to test the separate Superstar path. Both tests started an untagged offline Exhibition game from the game list. The script used controller buttons. A separate observer read game memory. Neither game used a pack or any additional code. The two random rosters each had 18 different characters.

| Setting | Default game | Nine-inning game |
| --- | --- | --- |
| Selected player | Waluigi, Home row 1, second base | Monty, Home row 0, center field |
| Stat bars before Y | 4 / 9 / 4 / 4 | 3 / 3 / 7 / 5 |
| Stat bars after Y | 6 / 10 / 6 / 6 | 5 / 5 / 9 / 7 |
| Observed duration | First pitch and first resolved play | 202 events, CPU 12, Local1 0 |
| Front Office opening check | Refused five innings | Matched the projected menu lineup |

The decompilation defines the offsets in `include/game/character_stats.h`. The bonus table is in `src/main/team_management/character_tables.c`. Compare all five pitch bytes, the 15 bytes from offset `0x28` and the four bars at offset `0x37`. The two speed bytes increased by 20. Ten other bytes increased by 50. Each bar increased by two up to ten. The other 17 players did not change.

In the second game, the same player retained the flag and bonuses through the last event. The observer checked the two captain slots after the game sorted the roster. Both captains were in batting row 2. The final HUD and report matched the 18 opening identities and flags. The first controller pitched with A and did not swing. The test used the game's auto fielding and running options. No pitcher changed.

Use these checks from the app folder with the private evidence root. The tests read files only.

```sh
node selftest/menu-star.mjs "$RUNS/menu_star" defaults
node selftest/menu-star.mjs "$RUNS/menu9" nine complete
```

The check derives temporary IDs for the observed roster and uses the opening logos. It cannot prove the order for two identical characters. It does not create a pack or add a result to a season. Require a separate check with the approved mode, repeated characters and a locked order. Keep the Fast Reset restriction for 2.3.0.

## Upstream change and acceptance

This was written before the fix. The checks still apply to 2.3.2.

Keep the HUD schema and payload layout. Correct the application step in ProjectRio/gecko after the final roster reorder and before play reads the stats. Apply each eligible selection once to its controller team and natural slot. Preserve hands and captain identity. Respect mode restrictions. Reject unsupported selections. A per-frame toggle can undo a selection. Repeated addition can stack bonuses. Setting the flag alone cannot apply the bonuses.

Regenerate the embedded `BOOT_TO_MATCH_TEMPLATE` in ProjectRio/client under the [template maintenance instructions](https://github.com/ProjectRio/client/blob/047575e5a0a2aedb5b0cf4e78e00ff3cba2e82cf/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp#L18-L41). A Gecko source change alone cannot update a released client. Keep the desktop guard until a supported release passes these checks.

- Reproduce the three rows above. Compare all 18 flags, attributes and capped bars with equivalent menu selections before the first pitch. Check the other DK copies separately.
- Swap P1 to Home. Change field positions and batting order independently. Check hands, captain slots and the selected duplicates. Repeat with a nonzero current batter.
- Repeat loading frames. Reset to an all-off game. Verify no doubled bonuses or stale flags. Test locked characters and incomplete orders. Require an explicit failure if the request cannot be applied.
- Complete a game. Compare the final HUD and report by side and roster slot. Repeat with Star Skills off. Check a permitted two-client mode for identical results and synchronization before league use.
