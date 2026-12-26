# The game freezes with custom textures on

## 1. Problem

With custom textures on, the picture can stop for good during a game. Rio has to be closed by force. Any system, Rio 2.3.0. It is rare and hits at random moments, when textures are released.

## 2. Cause

At commit 7e5b6a54, `CustomAssetLoader` (`Source/Core/VideoCommon/Assets/CustomAssetLoader.cpp`):

- Twice a second, the "Asset monitor" thread takes the lock `m_asset_load_lock` and loops over `m_assets_to_monitor` (line 34). For each entry it takes a temporary reference to the asset.
- If the game releases its own reference in that moment, the monitor's is the last one. The asset is then deleted inside the loop. The deleter (`CustomAssetLoader.h:69`) erases the entry that the loop is standing on.
- The loop goes on from an iterator that no longer points to anything, with the lock held. The video thread waits for the same lock and never gets it.

The lock is recursive (`CustomAssetLoader.h:93`), so the thread does not block itself. It breaks its own loop instead.

Proven with a unit test that releases an asset at the exact moment when the monitor visits it.

## 3. Change

- The monitor copies weak references under the lock and visits the assets without it. It can then safely be the one that deletes an asset.
- Assets are tracked by object, not by name. A deleted asset can no longer remove the entry of its replacement.
- The memory total only subtracts what was added, and follows a change of size when a file is loaded again. Assets that outlive a stop are forgotten, so they cannot affect the next game.
- The lock is an ordinary one now.

Rejected: only making the loop safe against erasing. The deleter would still run under the lock, and the memory total would still drift.

Newer versions of Dolphin have rewritten this class. Rio's work on Dolphin 2612 has no such monitor loop any more, so this change is for the 2.3 line.

## 4. How to test it

The unit test `CustomAssetLoaderTest` is the reliable way: the moment is too short to hit by hand.

    cmake -DENABLE_TESTS=ON ... && ninja CustomAssetLoaderTest && ./Binaries/Tests/CustomAssetLoaderTest

Expected: all tests pass. With the old `CustomAssetLoader.cpp` and `.h` the new test file does not compile, because it asks for the memory total.

By hand: play with a large texture pack and Prefetch off, and change stadiums and characters often. The picture must never stop.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| `fix/texture-monitor-freeze`, unit tests | Linux | 26 Dec 2026 | 1 | 35 of 35 test programs pass |
| Private 2.3.0 build with the same change | Linux and macOS | 24 Dec 2026 | three completed NetPlay games with a texture pack | no freeze |

## 6. Not tested, and open questions

- Windows.
- No player's freeze was traced to this line with a debugger. The fault in the code is certain; that it explains every reported freeze is not.

## 7. Where it is

Branch `fix/texture-monitor-freeze`, commit 3725c80a9c, on Rio's official `master` 7e5b6a54. Changed: `VideoCommon/Assets/CustomAssetLoader.cpp` and `.h` (115 lines added, 38 removed). New: `UnitTests/VideoCommon/CustomAssetLoaderTest.cpp` (328 lines).
