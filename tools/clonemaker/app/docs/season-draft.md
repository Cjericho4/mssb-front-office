# Import a draft from a spreadsheet

Use the [version 1 CSV template](season-draft-template.csv) after the auction.
Each import creates a new unlocked season. It does not change an existing season.
Use a season backup to restore a schedule, trades or results.

1. Open a copy of the template. Keep all 16 column names in the same order.
2. Set the code, number and playerId columns to text. This preserves leading zeros.
3. Replace the sample data. Enter ten rows for each club. Repeat the first eight fields on each row for that club.
4. Save as UTF-8 CSV with a comma separator. Keep empty columns. Keep one player on each line.
5. Import the CSV in Front Office. Enter a season name.
6. Check the club count and all ten players on each roster. Check the throwing hands and the stadiums.
7. Select the designated Bowser when you lock the draft, if applicable. Schedule the games separately.

The full 14-club draft has 140 player rows and one header row.
Rows can appear in any order. The club code groups the players. The spot sets their initial order.
For an error, check the indicated line in the CSV. The header is line 1.

## Club fields

| Column | Value |
| --- | --- |
| version | Enter 1 on every row. |
| code | Use 2–5 letters A–Z or digits. Use a different code for each club. |
| club | Enter a club name of up to 64 characters. |
| rio | Enter the exact Rio username or leave this field empty until game setup. |
| primary, secondary | Enter two six-digit colors. Include the leading # as in #115346. |
| venue | Use fixed, wild or flex. |
| stadium | For fixed and wild, enter Mario Stadium, Bowser Castle, Wario Palace, Yoshi Park, Peach Garden or DK Jungle. Leave this field empty for flex. |

## Player fields

| Column | Value |
| --- | --- |
| spot | Use 1 through 9 once each. Enter reserve or 10 for the last player. |
| source | Enter the native character ID from 0 through 53 or the exact Rio name. For example, 2 and DK select the same character. |
| name | Optionally enter a display name of up to 64 characters. |
| number | Optionally enter one to three digits. Keep leading zeros. |
| bat, throw | Enter L or R in each field. Left and Right are also valid. |
| captain | Mark one eligible active player with yes. Use no to exclude a player. If no player has yes, the first eligible active player with a blank field becomes captain. If none qualify, choose a captain before play. |
| playerId | Leave this field empty to create a new ID. To keep a known player ID, enter that player’s version 4 UUID from a prior league record. Use each ID only once. |

The initial field positions for spots 1–9 are P, C, 1B, 2B, 3B, SS, LF, CF and RF.
Change the batting order and field positions in Clubs.

Multiple players can use the same character. Give each copy a distinct name or number to help you identify it.
The importer never matches players by name or character. Each blank playerId gets a new ID on every import.
Keep the final comma when the last field is empty.

If you edit the CSV as text, put double quotes around a field that contains a comma.
Write a double quote inside a quoted field as two double quotes.
