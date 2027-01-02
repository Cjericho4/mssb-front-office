# Set up one private matchup in Project Rio

Use the same confirmed matchup on both computers. Both need the Rio version that the matchup names. Keep each texture pack and all disc-derived art local. Use the Rio controls. No separate installer or profile editor is necessary.

**Stop before an official game** until the mode owner approves the slot tags. A texture pack alone cannot give repeated characters separate looks. A Fast Reset lineup with Superstars needs Rio 2.3.2. See [Check a stock Rio result](stock-report-contract.md).

## Find the active folder

In Rio, select **File → Open User Folder**. Use that folder even if it differs from the list below. A portable install, a custom path or an older installation can change the location.

| System | Usual user folder |
| --- | --- |
| Windows | `%APPDATA%\Project Rio` or an existing `Documents\Project Rio` |
| macOS | `~/Library/Application Support/Project Rio` |
| Linux | `$XDG_DATA_HOME/project-rio` or `~/.local/share/project-rio`. Rio uses an existing `~/.project-rio` first. |

## Configure the texture code

Use the same Front Office build for both participants. Export a new matchup after an upgrade. A saved season can keep its player IDs and completed results. An old pack needs a new confirmation and export. Keep an earlier completed game with its original files.

### Private rehearsal

Build the pack first. Use the [verified install](#install-a-verified-matchup) or the [manual install](#install-a-local-export-manually). Then configure Rio.

1. Select **No Game Mode**. Use a private Rio profile. Do not submit a result.
2. Open **League textures · 65 lines · Private test** after the build. Select **Copy 65 lines**. If the app selects the text, use the system Copy command. A private folder export also contains `League-Player-Textures.txt`.
3. In the baseball game's properties, open **Gecko Codes**. Add one code. Give it a name. Paste all 65 lines in its body. The first line is `C2017814 00000040`. Enable the new entry. Disable previous texture codes, including the `C20C0770` version. Do this once per private profile.
4. Apply the new pack. Put it first. Deactivate every other League pack. Enable **Load Custom Textures**. Close Rio to save the changes. Open Rio again for the check.
5. Compare the active folder and both complete hashes. Check the names and numbers in both batting orders. Stop on a disagreement. Never reorder identical copies after confirmation. A native row cannot reveal that kind of exchange.

Front Office reads `Config/GFX.ini` and the four game files that Rio merges from `GameSettings`. The order is `G.ini`, `GYQ.ini`, `GYQE01.ini` and `GYQE01r0.ini`. A later file takes priority. An old texture code or a graphics override in any of them can stop the check. The message names the file. The installer rejects conflicting enabled texture codes in a private profile. It can install before activation. The first-pitch check requires the exact enabled body for a rehearsal and the correct active pack. These checks cannot see the code list after host synchronization or the image on either computer. Keep both players' visual checks.

### Official league mode

Do not paste personal codes into an official mode. Give the mode owner the exact code and the [review notes](league-review.md). Require confirmation of the mode ID, code revision and private test procedure. A tagged human game can publish activity before the final out. The app checks the local pack. It cannot certify the mode's code. Stop if the owner cannot confirm the mode.

With Rio 2.3.2 a starred player can start by Fast Reset. Older versions need the native menu path. There, select the player with **Y**. Check the individual bonuses. Stop if the mode cannot set a legal lineup. See the [Superstar review](stock-star-review.md).


## Install a verified matchup

1. Finish the last game. Save the last decoded HUD and report. Keep a record of the active packs and their order. Close Rio.
2. Open **Front Office → Open matchup…**. Select the organizer’s `Matchup.designs.json` or `Matchup.json`. Use local artwork for a plain matchup. Check both teams, controller order and player numbers.
3. Compare the two full hashes with the organizer through a separate trusted channel. For a menu start, compare the lineup and pack hashes. For Fast Reset, compare the HUD and pack hashes.
4. Select **Verify and install…**. Confirm the game has ended. Select the clean USA revision 0 ISO and the Rio user folder. The app rebuilds the pack and checks both hashes before installation. It rejects identical duplicate looks and conflicting pack folders.
5. Fast Reset backs up the previous `HudFiles/hud.json` before replacement. The menu pilot leaves it unchanged. The installer leaves an empty `.league-desk-install.lock` file to serialize installs. Rio does not use this lock. Keep Rio closed.
6. Activate the pack in Rio with steps 5 and 6 below. The app never changes the active packs. To undo an install, deactivate that pack, restore your previous list and apply it. Close Rio before restoring a saved HUD. Preserve any new result first.

## Install a local export manually

1. Finish the previous game. Save its two HUD files and report outside the user folder. Record the current active packs and their order. Close Rio.
2. Compare the full HUD and pack SHA-256 values from both local builds with the confirmed matchup. Stop on any difference. The short folder name does not verify the files.
3. Copy the complete `League <id>` folder into `TexturePacks`. Check for `TexturePacks/League <id>/pack.json`. Do not merge two packs or copy an extra parent folder.
4. For Fast Reset only, copy the numeric starting file to `HudFiles/hud.json`. Keep the original export. Rio overwrites the working file during play.
5. Open Rio. Select **Textures → Mario Superstar Baseball**. Select **Refresh**. Use **Open Texture Packs Folder** to check the destination if the pack is missing.
6. Enable **Load Custom Textures**. Prefetch is optional. Remove previous matchup packs from **Active Packs**. Select the new pack under **Available Packs**. Select **Add →**, then **Move Up** until it is first. Select **Apply**. Reopen **Textures** and check the name, order and loading option.

The first active pack wins for each filename. A lower pack can still supply other files. Restore the previous active list after the matchup.

## Start the game

**Offline CPU rehearsal.** Use a rehearsal file with no game mode and `TagSetID` equal to `-1`. In **Rio Config**, check the exact configured Player 1 name. Leave Player 2 unselected for CPU. Select **Local Fast Reset → Enable Fast Reset from HUD**. Wait for the success message. Start the game. Rio clears the option when emulation stops. Restore the starting file before a new rehearsal. This procedure does not verify league mode, network sync or public stats.

**Approved NetPlay match.** Use **All-Star Superstar Baseball League And Streamer Tournament** and nine innings. Check the approved mode ID, player names and controller assignments. Use the lobby pad assignments. In Game 3 the first scheduled club hosts and plays Away. Do not infer its controller port from its host role. After both players join, the host selects **Fast Reset** in the `Mario Superstar Baseball (GYQE01)` lobby. Check the message on both computers. For a new match, require event `0a` from the expected player. Recheck after any player joins or ports change.

Rio selects one valid HUD for everyone. It uses the host game ID when available and the earliest event for that ID. Otherwise it uses the first valid report as the reference. A success message does not prove both local inputs matched. Stop on a mode, name, source or event mismatch. Never change a tag ID to pass validation. Tagged human games can submit identifying data after the first event. Get an approved nonposting route before any private test. Use one pad per participant.

## Start from the regular menus

Use this pilot only with a mode that supports duplicate selection, model loading and the slot code. Confirm permission for a private test. Do not use Fast Reset. Select both approved rosters. After the game sorts the teams, enter the confirmed batting order and positions. Set the Stars with Y. Check both hands again. The game can change the sort and clear Stars when you return to character select. For a repeated captain character the last copy must be the captain. Confirm the actual logos and club sides.

Follow the [opening checks](stock-report-contract.md) before the first pitch. The menu path requires an opening event with `Loaded from HUD = 0`. A menu export does not prove the mode supports this path.

## Check the broadcast and result

On each computer, open the local Project Rio Stream Helper (PRSH). Select **Connections → Project Rio → Browse**. Choose the local `HudFiles/decoded.hud.json`. Enable **Follow on Scoreboard 1**. Use **Connections → MSB image pack → Import** for PRSH icons. This image pack is separate from the Rio texture pack.

Follow the [player label guide](stock-overlay.md) to start both watchers before the first pitch or pickoff. After the opening, start the two private label URLs and check that both boards update. Compare the players, sides and score. Check two copies of the same character in the game. PRSH uses character icons, so identical icons cannot confirm individual outfits. Stop if the HUD is stale or a desync occurs.

Before another game, save the last `HudFiles/decoded.hud.json` and its matching `StatFiles/MarioSuperstarBaseball/decoded.*.json`. Follow the [result checks](stock-report-contract.md).

## Source checks

Rio paths below start at `Source/Core/` in client `2.3.0` (`047575e5`). Line numbers differ in later versions. The references below describe source checks. Verify the installed build on each computer.

- Game files and codes — `Core/ConfigLoaders/GameConfigLoader.cpp` 35–62 and 170–200, `Core/GeckoCodeConfig.cpp` 288–352, `Core/CheatCodes.h`, `Common/IniFile.cpp` 238–316. A selected game mode ignores saved personal codes (`Core/GeckoCode.cpp` 71–110).
- User folder and paths — `DolphinQt/MenuBar.cpp` 217–218, `UICommon/UICommon.cpp` 283–289, 317–400 and 405–479, `Common/CommonPaths.h` 16–22 and 61–63, `Common/FileUtil.cpp` 841–843 and 866.
- Packs — `DolphinQt/ToolBar.cpp` 133–143, `DolphinQt/Config/TexturePackManagerDialog.cpp` 347–375, 507–541, 573–634 and 936–950, `Core/Config/GraphicsSettings.cpp` 64, `VideoCommon/HiresTextures.cpp` 101–165.
- Local start — `DolphinQt/Config/LocalPlayersWidget.cpp` 148–150 and 411–507, `Core/MSB_HUDStateLoader.cpp` 940–1057.
- Network start — `DolphinQt/NetPlay/NetPlayDialog.cpp` 1100–1120 and 1253–1279, `Core/NetPlayServer.cpp` 789–809 and 825–880, `Core/NetPlayClient.cpp` 1721–1785 and 1803–1838.
- Reports — `Core/MSB_StatTracker.cpp` 308–325, 527–539, 598–617, 1046–1066 and 1894–1900.
- PRSH `535b3e2` — `README.md` 65–87 and 175–182, `public/layout/lib/rio-data.js` 23–26 and 142–163.
