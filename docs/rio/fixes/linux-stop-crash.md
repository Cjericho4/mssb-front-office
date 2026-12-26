# Rio crashes on Linux when a game is stopped

## 1. Problem

Sometimes Rio closes by itself when a game is stopped, by the player or because the other NetPlay player left. The game itself was fine and its stat file is already written. In NetPlay, the player also drops out of the lobby.

Seen on Linux with the Vulkan backend and an NVIDIA card, Rio 2.3.0. About one stop in ten. Windows with Vulkan uses the same code; it was not tried there. Direct3D, Metal and OpenGL do not use it.

## 2. Cause

At commit 7e5b6a54, `VideoBackend::Shutdown` in `Source/Core/VideoBackends/Vulkan/VKMain.cpp` (line 246):

1. Rio presents each frame on its own thread, "VK submission" (`CommandBufferManager.cpp:222`, `vkQueuePresentKHR` at line 442).
2. When a game stops, `Shutdown` calls `vkDeviceWaitIdle` (line 249). That waits for work that the driver already has. It does not know about a frame that still waits on Rio's thread.
3. `ShutdownShared` (line 254) destroys the swap chain (`VideoBackendBase.cpp:421`).
4. The thread presents its last frame to the destroyed swap chain, and the driver reads through an empty pointer.
5. Only then does `Shutdown` wait for the thread, when it destroys the command buffer manager (line 258).

How it was proven:

- The crash address in our test build is the return address of the call to `vkQueuePresentKHR`.
- The kernel log names the thread: `VK submission t: segfault at 58 ... in libnvidia-glcore.so`. All four crashes of the official program are at the same instruction in the driver.
- Waiting for the thread first makes the crash go away, see section 5.

Dolphin has the same order in its current `master` (read on 26 December 2026), and so does Rio's work on Dolphin 2612.

## 3. Change

`Shutdown` waits for the submission thread before it does anything else. Five lines.

It cannot make a stop hang that did not hang before: the old code waits for the same thread a few lines later.

Considered:

- **Dolphin's fix "Eliminate m_last_present_done flag" (1554e4ab6c).** It repairs a different fault of the same thread during the game: the next picture can be requested while the last one is still being presented. It does not change the shutdown. Rio 2.3.0 does not have it. It would make a good separate change.
- **Turning off "Backend Multithreading".** That should avoid the crash, but costs speed. Not tried.

## 4. How to test it

1. On Linux with an NVIDIA card, choose Vulkan and turn off Confirm on Stop.
2. Start the game, wait two to five seconds, close only the game window. Repeat at least 40 times.
3. Look at `journalctl -k | grep "VK submission"`.

Expected: Rio stays open every time and there is no new line. Without the change, expect a few crashes in 40 stops.

## 5. Tested

RTX 2070 SUPER, driver 610.57, X11 without a real screen (Xvfb), offline, 26 December 2026. A script started the game and closed the game window.

| Build | Stops | Crashes |
|---|---|---|
| Official Rio 2.3.0 for Linux | 40 | **4** |
| The looks prototype, 6dca394f, without the change | 40 | **2** |
| Official source 7e5b6a54 with the change | 100 | **0** |
| The looks prototype with the change, fc471ab2 | 60 | **0** |
| `fix/linux-stop-crash`, unit tests | 1 | 34 of 34 programs pass |

Before that, the crash was seen in NetPlay games on 22, 23, 24 and 25 December 2026.

## 6. Not tested, and open questions

- A real screen, AMD and Intel cards, and Windows with Vulkan.
- NetPlay with the change.
- The same fault is in Dolphin. Dolphin only takes changes from people who understand and stand behind them, so somebody at Rio would have to decide whether to report it there.
- In the 2612 branch, Rio's rules ask for a `// Project Rio:` comment and an entry in `Tools/dolphin-files.txt` for each changed Dolphin file. This branch is for the 2.3 line and does not have them.

## 7. Where it is

Branch `fix/linux-stop-crash`, commit 1e0030c992, on Rio's official `master` 7e5b6a54. One file: `VideoBackends/Vulkan/VKMain.cpp`, 5 lines added.
