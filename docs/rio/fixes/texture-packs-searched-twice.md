# "One or more textures at path ... were already inserted"

## 1. Problem

With any texture pack on, the log shows this error at every start of a game, also when no texture is there twice:

    One or more textures at path '...' were already inserted

The message is harmless by itself. But the same fault keeps textures active after their file was deleted, or after another game was started, until custom textures are turned off and on. All systems, Rio 2.3.0.

## 2. Cause

At commit 7e5b6a54, starting a game searches the packs twice:

- when the video backend starts: `TextureCacheBase.cpp:103` calls `HiresTexture::Init`, which calls `Update`,
- and when the title loads: `ConfigManager.cpp:220` calls `HiresTexture::Update`.

`Update` adds what it finds to the results of the search before (`HiresTextures.cpp:181`). On the second search every texture is already there, so every pack is reported (line 206). A texture whose file is gone is never removed.

The second search runs on the CPU thread while the video thread may already be looking up textures in the same tables, without a lock.

Shown by reading, and in the game: a test pack of eight files with eight different names gave the message.

## 3. Change

- A search replaces the last result. Textures whose file is the same stay loaded.
- A lock protects the tables.
- The message is kept. It now means what it says: a texture is in two files, and the first one wins.

Rejected: removing one of the two searches. The first one is needed for the settings window and the second one for a changed title.

## 4. How to test it

1. Put one PNG with a texture name into `Load/Textures/GYQE01/`, and turn on Load Custom Textures.
2. Write the video log to a file and start the game.
3. Expected: no "already inserted" line. Without the change there is one.
4. Put a second file with the same name into a subfolder and start again. Expected: now the line appears.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| 2.3 line without the change | Linux and macOS, normal pack of 8 files | 25 Dec 2026 | 1 start each | message, no duplicate file |
| `fix/texture-packs-searched-twice`, unit tests | Linux | 26 Dec 2026 | 1 | 35 of 35 test programs pass |
| Official source 7e5b6a54, pack of 8 files | Linux | 26 Dec 2026 | 1 start | message |
| All fixes together, same pack | Linux | 26 Dec 2026 | 1 start | no message |

## 6. Not tested, and open questions

- Windows.
- Rio's work on Dolphin 2612 no longer calls `Init`, but `Update` still adds to the last result. There, `Update` runs when a title loads (`ConfigManager.cpp:343`) and when the texture settings change. If a second title loads in the same session, it may need the same change.

## 7. Where it is

Branch `fix/texture-packs-searched-twice`, commit 75d0e65592, on Rio's official `master` 7e5b6a54. Changed: `VideoCommon/HiresTextures.cpp` and `.h` (102 lines added, 58 removed). New: `UnitTests/VideoCommon/HiresTexturesTest.cpp` (143 lines).
