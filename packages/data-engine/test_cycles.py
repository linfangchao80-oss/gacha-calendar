import unittest
from datetime import datetime, timedelta

from cycles import DAY, HORIZON, endgame_events, upcoming_resets


def bj(local):
    return datetime.fromisoformat(local + "+08:00")


def select(rows, game):
    return [r for r in rows if r["gameId"] == game]


def active(instant, game):
    return [r for r in select(endgame_events(instant), game)
            if datetime.fromisoformat(r["startTime"]) <= instant < datetime.fromisoformat(r["endTime"])]


def starts(instant, game):
    return [(r["id"].split(":")[2], r["startTime"][:16])
            for r in select(upcoming_resets(instant), game)]


class CycleTests(unittest.TestCase):
    def test_same_instant_from_other_timezones(self):
        rows = endgame_events(bj("2027-01-01T04:00"))
        for val in ["2026-12-31T20:00Z", "2026-12-31T12:00-08:00", "2027-01-01T01:30+05:30"]:
            self.assertEqual(rows, endgame_events(datetime.fromisoformat(val)))
        self.assertTrue(all(e[k].endswith("+08:00") for e in rows for k in ("startTime", "endTime")))

    def test_naive_time_rejected(self):
        with self.assertRaises(ValueError):
            upcoming_resets(datetime(2026, 12, 26))

    def test_exact_window_boundaries(self):
        start = bj("2026-12-02T04:00")
        self.assertIn(("deadly", "2026-12-02T04:00"), starts(start, "zzz"))
        self.assertNotIn(("theater", "2027-01-01T04:00"), starts(start, "genshin"))
        later = start + timedelta(microseconds=1)
        self.assertNotIn(("deadly", "2026-12-02T04:00"), starts(later, "zzz"))
        self.assertIn(("theater", "2027-01-01T04:00"), starts(later, "genshin"))

    def test_genshin_calendar_months(self):
        for year, length in [(2027, 28), (2028, 29)]:
            now = bj(f"{year}-02-16T04:00")
            for row in active(now, "genshin"):
                self.assertEqual(datetime.fromisoformat(row["endTime"]) -
                                 datetime.fromisoformat(row["startTime"]), length * DAY)
        self.assertEqual(starts(bj("2026-12-26T17:00"), "genshin"),
                         [("theater", "2027-01-01T04:00"), ("abyss", "2027-01-16T04:00")])

    def test_hsr_different_refresh_and_playable_intervals(self):
        now = bj("2026-12-28T04:00")
        self.assertEqual(starts(now, "hsr"), [
            ("apocalyptic", "2026-12-28T04:00"), ("fiction", "2027-01-11T04:00"),
            ("chaos", "2027-01-25T04:00")])
        self.assertEqual(len(active(now, "hsr")), 3)
        for row in select(endgame_events(now), "hsr"):
            self.assertEqual(datetime.fromisoformat(row["endTime"]) -
                             datetime.fromisoformat(row["startTime"]), 42 * DAY)

    def test_zzz_one_off_change(self):
        before = active(bj("2026-12-02T03:59:59"), "zzz")
        self.assertIn("2026-12-02T04:00:00+08:00", [r["endTime"] for r in before])
        now = bj("2026-12-02T04:00")
        self.assertEqual(starts(now, "zzz"), [
            ("deadly", "2026-12-02T04:00"), ("shiyu", "2026-12-11T04:00"),
            ("deadly", "2026-12-18T04:00"), ("shiyu", "2026-12-25T04:00")])
        changed = next(r for r in active(now, "zzz") if ":deadly:" in r["id"])
        self.assertEqual(changed["endTime"], "2026-12-18T04:00:00+08:00")

    def test_zzz_fridays_across_new_year(self):
        self.assertEqual(starts(bj("2026-12-26T10:00"), "zzz"), [
            ("deadly", "2027-01-01T04:00"), ("shiyu", "2027-01-08T04:00"),
            ("deadly", "2027-01-15T04:00"), ("shiyu", "2027-01-22T04:00")])

    def test_hi3_settlement_gaps(self):
        for date in ["2026-12-21", "2026-12-25"]:
            start = bj(date + "T15:00")
            end = start + timedelta(hours=55)
            self.assertFalse(active(start - timedelta(seconds=1), "hi3"))
            self.assertEqual(len(active(start, "hi3")), 1)
            self.assertEqual(len(active(end - timedelta(seconds=1), "hi3")), 1)
            self.assertFalse(active(end, "hi3"))

    def test_daily_sweep_across_leap_year(self):
        for day in range(500):
            now = bj("2026-11-01T04:00") + day * DAY
            rows = endgame_events(now)
            self.assertEqual(len(rows), len({e["id"] for e in rows}))
            for row in rows:
                start, end = map(datetime.fromisoformat, (row["startTime"], row["endTime"]))
                self.assertTrue(start < now + HORIZON and end > now and start < end)
            live = [e for e in rows if datetime.fromisoformat(e["startTime"]) <= now]
            for game, count in [("genshin", 2), ("hsr", 3), ("zzz", 2)]:
                self.assertEqual(len(select(live, game)), count, (game, now))
