"""Run PYTHONPATH=server/rio python3 -B mercy_check.py from PRSH 535b3e2 with pyrio 16284ca.
Synthetic frames only. Away bats first. Controller 0 is P1 and 1 is P2.
Expected is the game rule. Pinned is the expected parser output for each controller.
Game rules use c12146e51 src/game/match_setup/match_flow.c:1216-1295.
Assume mercy threshold 10 when enabled and extra innings available after nine.
X means unreachable, ? means a score alone cannot settle the outcome.
Exit on a parser change. A successful run reproduces the pinned discrepancies.
"""
from pyrio.stat_file_parser import HudObj

# name, inning, half, away, home, outs before, outs made, expected (mercy off/on), pinned (P1/P2)
cases = [
    ("T6 before third out", 6, 0, 0, 10, 2, 0, (0, "X"), (0, 0)),
    ("T6 home leads ten", 6, 0, 0, 10, 2, 1, (0, "X"), (1, 1)),
    ("T6 away leads ten", 6, 0, 10, 0, 2, 1, (0, 0), (0, 1)),
    ("B6 home reaches ten on scoring play", 6, 1, 0, 10, 0, 0, (0, 1), (0, 0)),
    ("B6 away leads ten", 6, 1, 10, 0, 2, 1, (0, 1), (1, 1)),
    ("B6 below ten", 6, 1, 0, 9, 2, 1, (0, 0), (0, 0)),
    ("T9 away leads", 9, 0, 2, 1, 0, 0, (0, 0), (0, 1)),
    ("T9 away leads third out", 9, 0, 2, 1, 2, 1, (0, 0), (0, 1)),
    ("T9 home leads third out", 9, 0, 1, 2, 2, 1, (1, 1), (1, 1)),
    ("B9 home walkoff updated score", 9, 1, 1, 2, 0, 0, (1, 1), (1, 0)),
    ("B9 walkoff RBI absent from score", 9, 1, 1, 1, 0, 0, ("?", "?"), (0, 0)),
    ("B9 away wins third out", 9, 1, 2, 1, 2, 1, (1, 1), (1, 1)),
    ("B9 tied third out", 9, 1, 1, 1, 2, 1, (0, 0), (0, 0)),
]
count = changed = mismatches = skipped = inconclusive = 0
print("scenario,first_controller,mercy,expected_game_over,observed_game_over,pinned_game_over")
for name, inning, half, away, home, outs, made, expected, pinned in cases:
    for first in (0, 1):
        for mercy in (0, 1):
            frame = {
                "Event Num": "1b", "Inning": inning, "Half Inning": half,
                "Innings Selected": 9, "First Batting Team": first, "Mercy On": mercy,
                "Away Score": away, "Home Score": home, "Outs": outs, "Num Outs During Play": made,
            }
            # The winning run is known from the scenario, not from a tied scoreboard.
            observed = int(HudObj(frame).game_over())
            print(name, first, mercy, expected[mercy], observed, pinned[first], sep=",")
            count += 1
            changed += observed != pinned[first]
            if expected[mercy] == "X":
                skipped += 1
            elif expected[mercy] == "?":
                inconclusive += 1
            else:
                mismatches += observed != expected[mercy]
print(f"synthetic cases={count} skipped={skipped} inconclusive={inconclusive} discrepancies={mismatches} changes_from_pin={changed}")
raise SystemExit(int(changed != 0))
