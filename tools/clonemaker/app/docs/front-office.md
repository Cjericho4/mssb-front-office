# Front Office

**Do you play in somebody else's league?** Read [My league](my-league.md) instead. It is one page.

Use Front Office after the auction. Keep one authoritative season on the organizer’s computer. Send each streamer a matchup. Keep the season, private artwork, disc and account files off the broadcast.

**Pilot status.** The desktop application manages a season and builds local packs. Official league play still requires mode approval, two-computer validation and checks on the actual costumes. Do not use a public match to test scoring.

## First five minutes

1. Start MSSB Clone Maker. Select **Front Office**. The Studio and Tournament tools remain available for earlier projects.
2. Select **Try an exhibition**. This creates a practice season with two clubs. The practice names and shirt numbers are examples. The application contains no game disc or finished uniforms.
3. In **Clubs**, move Cedar, number 24, to the first batting slot. Move him to left field. Check that his name, number, throwing hand and player ID remain together.
4. Open **Schedule**. Choose **Set up game**. Check the home club, the visiting club, the host and the park. Confirm both nine-player orders. Open **View lineup** to see each player’s short ID.
5. Back up the season. In **Trades**, exchange Cedar for Beacon. Check both clubs. Confirm a new lineup for an unplayed game. A linked or completed game keeps the old club and slot.

Use the [published Season 2 practice rosters](season-two.md) for a larger rehearsal. Keep the private ID list with the practice backup.

## Prepare January’s draft

Use **+ New season → Save CSV template…**. Replace the two example clubs. Follow the [CSV guide](season-draft.md). Leave new player IDs empty. Reuse the same player ID only for the same drafted individual. Preserve leading zeros in shirt numbers.

Select **Import draft CSV…**. Check all 14 clubs, 140 players and 14 stadium rights. A complete club has nine starters and one reserve. Enter the actual Rio usernames when available. Do not guess an account name or a game mode ID.

Select **Lock draft**. Identify Captain-Locked Bowser by his individual ID if the draft includes that pick. Verify each club has a captain-eligible starter before its first game. Use **Schedule season** to create all 91 regular series before adding individual regular-season series. Review host assignments with the league.

Back up the season after the draft and after each accepted transaction or result. Restore creates a separate local copy. It preserves the original league and player IDs. Two restored copies do not synchronize. A new season can carry over clubs and IDs without carrying over scores. The app stores results per season.

## Change a club

- Select the batting slot or field position in **Clubs**. Check the other affected row. Use **C** for captain and the star control for Superstar. Check batting and throwing hands separately.
- Select **Bench** to rotate the reserve. The reserve has an ID but no live roster slot. Use all ten drafted players during a regular series and by the end of Game 2 of a playoff series.
- In **Trades**, add the participating clubs. List each player or stadium and the receiving club. Keep ten players and one stadium per club. Review the proposal. Record consent and the effective date outside the app. Execute only on the agreed date or veto the proposal. Until execution, ownership stays unchanged.
- Use **Close trades** on the commissioner’s deadline. It closes this copy permanently. Keep the backup.
- Select **Club details** to check fixed, Wild Card or Flex rights. A Wild Card locks one choice. Its new owner can switch once after a trade. A Flex owner chooses a park per game. Use the agreed choice or the Rio draw when both clubs share the Game 3 stadium.
- Select **Rio roster…** to save the club for the Rosters window of Rio 2.3.2. See [Quick Match and Rio rosters](rio-rosters.md).

## Prepare the uniforms

1. In **Artwork**, choose the club and scope. Set a common design or separate home and away designs for each native character. Choose **Individual player** for marks that travel with that person.
2. Use **Export templates…** with a clean USA revision 0 ISO. Keep the templates private. Check the correct body texture for that character. The game uses different layouts for different models.
3. Draw original uniform shapes on a separate transparent layer. Export only that layer as a static PNG. Preserve the template name and aspect ratio. Use the scale choices shown by the app. Put a personal number on the individual layer.
4. Choose **Original overlay → Add PNGs…** and review the selection. Save the changes. The player layer goes on top of the club layer. A **Private replacement** can replace the whole texture. Keep replacements on the local computer.
5. Back up each artwork selection separately. The local artwork library is separate from the season backup. A season backup carries only close-up pictures in their original size, so it cannot show that a pack will build. Larger and distant pictures are in the artwork backup. Copies that share player or club IDs also use the same local artwork library.

### Check both camera views

Open `README.txt` in the template folder. Use the row for the part you edit. The close-up and distant models have separate texture numbers. The size in each name comes from that model on the disc. Keep the name when you scale the PNG.

| Entry in the template guide | Action |
|---|---|
| Automatic copy | Add the close-up file. To change only the distant view, add the specified `far_` file. It overrides the copy in that layer. |
| One or more distant names | Draw on the matching distant template. Add the distant PNG to the same club or player layer as the close-up PNG. Use the parts you edited. |
| No verified pairing | Leave the close-up part out. Report the character and the file name if you need that part. |

For example, a Toad vest uses `t12_64x64.png` and `far_t08_128x128.png`. Keep the cap unchanged unless you also want to edit the spots. If you change the spots, add `t10_64x64.png` and `far_t07_128x128.png`. A Koopa can use `t07_128x128.png` and `far_t07_64x64.png` in the same selection.

Check the **Close-up** and **Distant** labels before you save. Select the matching **Original overlay** or **Private replacement** folder from Uniform Maker. Add only PNGs for the selected character. Keep game images and private replacements local. Share only your own overlays with permission.

Use a version of Front Office that supports distant PNGs on both computers. If an older build asks you to keep the exported name when you open a `far_` file, upgrade Desk. Keep the prefix. An older pack that used automatic copies needs no new PNGs.

If Rio uses one filename for two different images, Front Office stops the export. Keep the warning. Check both images and the selected texture code. The older occurrence code can share names between different characters. Use the matching 65-line Front Office setup for private rehearsals. Check the game mode with the organizer before online play.

Season backups use format 2. Front Office also reads format 1 and keeps the original file unchanged. A release that reads only format 1 cannot open a format 2 backup. Use the same Front Office release on both computers. A backup, matchup or design file from a newer release stops with its format number.

A shirt number in the roster labels the player. It does not paint a number on the body. Check the composed look in close, field and results views. A pixel difference alone cannot prove viewers can tell players apart.

## Prepare one game

| Start method | The app exports | Check before play |
| --- | --- | --- |
| Fast Reset | Local pack, matchup, numeric starting HUD | Superstars need Rio 2.3.2. Confirm the mode accepts the HUD and supports duplicate models. |
| Rio menus · pilot | Local pack and matchup. No starting HUD. | Confirm native duplicates, model fixes and slot tags in the approved mode. Enter all 18 rows after the game sorts the draft. Set Stars with Y. Check hands, captain and logos. |
| Quick Match | A matchup file with one fingerprint. No pack, disc, texture code or HUD. | Both players need Rio 2.3.2. The league's Game Mode needs the tag **Quick Match Allowed**. All copies of a character look the same. See [Quick Match](rio-rosters.md#play-a-game-with-quick-match). |

Choose the **Rio version** for the game. New lineups start with 2.3.2. Front Office also supports 2.3.1 and 2.3.0. Both players need the chosen version, because Front Office refuses files from any other. To change it, confirm the lineup again and build a new pack. Saved 2.3.0 lineups keep their version.

1. Select the exact Rio display names and lobby controller numbers. P1 means controller 1. Treat hosting, batting first and park ownership as separate decisions. **Host** in the schedule is the club that should open the lobby by the league's plan. Front Office does not check who really did, and Rio's files do not say. Use **Offline rehearsal** for a private local practice. An official match needs the approved numeric mode. A tagged human game can post data after the first event. Get an approved private test route before play.
2. Check the park, settings and start method. Review both teams. Confirm each duplicate by name, number, player ID and batting row. A later change requires a new confirmation and pack.
3. Select **Build pack…**. Choose your own clean USA ISO and an output folder. Check the coverage report. A review export with identical duplicate looks cannot be linked or installed. Correct the art first.
4. If all artwork layers are original and you can share them, select **Save matchup with original designs…**. Send the resulting file privately to both streamers. Otherwise use **Matchup.json**. Each participant must have matching local artwork. Do not send the compiled pack, replacements or ISO.
5. Both participants use **Open matchup… → Verify and install…**. The receiving app checks the two fingerprints. Compare both hashes independently with the organizer. Follow [Rio setup](stock-setup.md) on each computer. Enable the correct pack and disable older matchup packs.

## Start both broadcasts and record one result

Share the [Stream Helper book](stock-book.md) once for the league. Confirm the mode name and badges. Follow the [PRSH and OBS guide](stock-overlay.md) for **each** player. Start the local watcher before the first pitch. Check both live IDs. The name labels use the official Stream Helper feed and the local Rio HUD. They do not change PRSH or its public statistics.

1. On each receiving computer, open the matchup. Select **Capture opening… → Watch first pitch…** before the first pitch or pickoff. Wait for **Files verified** on both computers. Play the first event. Compare the new Rio game IDs.
2. Select **OBS player labels… → Start OBS labels…** on each computer. Select the same Rio folder. Paste each private URL in a local Browser Source. Keep both applications open. Check that both show the right batter and pitcher before going live.
3. After play, each streamer selects **Save result for organizer…**. Select the correct side. Choose the Rio user folder. Give the small result file to the organizer privately. Keep the original Rio files until the organizer confirms the score. Hide the live board at the finish. Check the final report. Use **Save OBS final…** for a separate final scene.
4. In **Schedule**, the organizer selects **Compare both results…** and opens both files together. Use **Use practice result…** for a single human against a CPU. Check both senders and the game ID. Review the score and pitcher changes. Record one result. Make a backup. Stream Helper refuses games loaded from a HUD until you [write a credit file](fast-reset-credit.md).
5. Reopen the same matchup if you close the app during play. The device remembers one opening. Select **Forget opening** after you save the result. Confirm a restart with the organizer before capturing a different opening.

For local practice only, the organizer can also use **Link live game…** and **Import result…** with original Rio files. Keep one season record. Do not overwrite a season with a participant’s backup.

Use [result checks](stock-report-contract.md). Review the final score, the 18 credited players and the pitching warnings. Confirm fatigue and legal field changes with both players. Preserve the uncapped score. The standings cap the run differential at ten per game. Rehearsals cannot add wins or player totals.

## Rules that still require a person

- Confirm the auction pool, budgets, bid timing, owner consent, final trade date and veto decisions. The app starts at the completed draft.
- Confirm the official mode, wall jumps, Klaptrap behavior, nine innings and allowed codes. A local pack cannot change the official rules.
- Review pitching fatigue and field changes. Each club gets one free fielder swap. Further swaps require a pitcher change and are limited to one per inning. Check the tired-pitcher exception separately.
- Resolve tied seeds. Set the 14-team bracket with four double byes. Record the opponent choices before the final eight. Use the commissioner’s playoff rotation and series length. The Kingdom Series is best of seven.
- Handle conduct, disputed plays, emergency rulings and the league website outside the app.

For engineering evidence and stop conditions, see the [integration review](league-review.md), [Fast Reset issue](stock-star-review.md) and [season simulation](season-simulation.md).
