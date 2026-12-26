# Rio closes itself when the game ends while the stop question is open

## 1. Problem

With "Confirm on Stop" on, closing the game window asks "Do you want to stop the current emulation?". If the game ends for another reason while that question is open, for example because the other NetPlay player leaves, Rio aborts.

Seen on macOS (Apple silicon) with the public Rio 2.3.0. The code is the same on Windows and Linux.

## 2. Cause

At commit 7e5b6a54:

1. `MainWindow::RequestStop` (`Source/Core/DolphinQt/MainWindow.cpp:926`) shows the question. `ExecMessageBox` (`QtUtils/ModalMessageBox.cpp:21`) creates the box as a local variable, on the stack (line 26). Its Qt parent is the game window. The main thread now runs inside the box's own event loop.
2. The game ends. `MainWindow::HideRenderWidget` (`MainWindow.cpp:1221`) calls `m_render_widget->deleteLater()` (line 1244).
3. The box's event loop carries out that delete. A Qt widget deletes its children, so it frees the box, which is an address on the stack. The program aborts.

How it was proven:

- The crash report of a Mac was matched to the public program (same UUID). Frame 32 is the return address behind `QDialog::exec` in the function that shows the question.
- A test program on Linux uses the real window code of Rio and a stand-in for the emulator. It aborts in the same place, and AddressSanitizer names the box as the freed variable.

The functions are the same as in Dolphin. Dolphin issue 13037 looks like the same crash and was closed without a fix.

## 3. Change

Before the window is scheduled for deletion, `ModalMessageBox::DismissAll` closes the boxes that belong to it, as "no answer", and takes them away from the window. Each box then lives until its own function returns.

Rejected: creating the box on the heap with a guarded pointer. On macOS, Qt's native alert still runs inside `exec` when the box is deleted, and uses the deleted object (read in Qt's source, not run).

What the player sees now: the question and the game window close, and Rio stays open.

## 4. How to test it

1. Turn on Config > Interface > Confirm on Stop.
2. Start a NetPlay game between two computers.
3. On one of them, close the game window and leave the question open.
4. On the other one, leave the game.

Expected: the question and the game window close. Rio keeps running and is back in the lobby. Without the change, Rio aborts.

## 5. Tested

| Build | System | Date | How often | Result |
|---|---|---|---|---|
| Window code of 2.3.0 in the test program, Qt 6.12.1 | Linux, no display and X11 | 23 Dec 2026 | 16 cases each | 8 of 16 abort |
| The same with the change | Linux, no display and X11 | 23 Dec 2026 | 16 cases each | 16 of 16 pass |
| Same 16 window cases, both versions | macOS 27.2.1, Apple M5 Max, Qt 6.12.1 without a display, run by the tester | 26 Dec 2026 | 1 each | official code: 8 of 16 fail. With the change: 16 of 16 pass |
| `fix/mac-stop-question-crash` | Linux, full build and unit tests | 26 Dec 2026 | 1 | builds, 34 of 34 test programs pass |

The 16 cases include: the other player leaves, quitting Rio from the question, a stop from another path, a warning box, two boxes, 40 repeats, and full screen.

## 6. Not tested, and open questions

- The steps in section 4 with the full program on a Mac and on Windows, with the change.
- `GBAWidget` has the same pattern: it is deleted when its core stops and can own a message box. It only matters with an emulated GBA window. Should it get the same change?
- If the question belongs to the main window (full screen, or render to main window), it stays open after the game has ended. That is not a crash and was left alone.

## 7. Where it is

Branch `fix/mac-stop-question-crash`, commit b49740b39f, on Rio's official `master` 7e5b6a54. 3 files, 23 lines added: `DolphinQt/MainWindow.cpp`, `DolphinQt/QtUtils/ModalMessageBox.cpp` and `.h`.
