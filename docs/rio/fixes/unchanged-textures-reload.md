# Unchanged custom textures are loaded again and again

## 1. Problem

With custom textures on, Rio keeps reading texture files from the disk during the game although no file has changed. Each time, other texture work has to wait, so the game can stutter. Linux and macOS, Rio 2.3.0. Windows uses other code and is not affected.

## 2. Cause

At commit 7e5b6a54, `FileTimeToSysTime` in `Source/Core/VideoCommon/Assets/DirectFilesystemAssetLibrary.cpp`:

- It converts the time of a file with the current time of two clocks, and reads both clocks on every call (lines 29 and 30).
- The time between the two reads is never quite the same. So the converted time of the same file moves by some nanoseconds.
- The asset monitor compares it with the time of the loaded texture. When it is a little later, the file looks changed and is loaded again.

Measured: about one check in four said "changed". The monitor checks every loaded texture twice a second.

## 3. Change

The clocks are read once, and the same conversion is used every time.

Rejected: `std::chrono::clock_cast`, as on Windows. Not every compiler that Rio uses has it. Rejected as well: rounding the time, because a real change in the same second would be missed.

## 4. How to test it

Run the unit test `DirectFilesystemAssetLibraryTest`. It asks for the time of one file 10,000 times and expects one answer. Then it changes the file by two seconds and expects a difference of exactly two seconds.

Expected: it passes. With the old code it fails.

By hand on Linux: start a game with a texture pack and Prefetch on, and watch the files with `inotifywait -m -e open <pack folder>`. After loading, nothing may be opened any more.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| `fix/unchanged-textures-reload`, unit tests | Linux | 26 Dec 2026 | 1 | 35 of 35 test programs pass |
| Old code with the new test | Linux | 26 Dec 2026 | 1 | the test fails |

## 6. Not tested, and open questions

- macOS was not measured on its own, only read. It uses the same lines.
- Rio's work on Dolphin 2612 watches files in another way, so this change is for the 2.3 line.

## 7. Where it is

Branch `fix/unchanged-textures-reload`, commit 334c04e1bc, on Rio's official `master` 7e5b6a54. Changed: `VideoCommon/Assets/DirectFilesystemAssetLibrary.cpp` (4 lines added, 2 removed). New: `UnitTests/VideoCommon/DirectFilesystemAssetLibraryTest.cpp` (43 lines).
