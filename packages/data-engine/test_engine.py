from datetime import datetime, timedelta
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from contract import CATEGORIES, EVENT, GAMES, SCHEMA, validate
from cycles import DAY
from generate import build, publish

HERE = Path(__file__).resolve().parent
NOW = datetime.fromisoformat("2026-12-26T17:00:00+08:00")


class EngineTests(unittest.TestCase):
    def test_shared_types_match(self):
        source = (HERE.parent / "shared/src/types.ts").read_text(encoding="utf-8")
        for name, expected in [("GameId", GAMES), ("EventCategory", CATEGORIES)]:
            block = re.search(rf"type {name}\s*=(.*?);", source, re.S).group(1)
            self.assertEqual(set(re.findall(r"""['"](\w+)['"]""", block)), set(expected))
        for name, spec in [("EventsPayload", SCHEMA), ("GameEvent", EVENT)]:
            block = re.search(rf"interface {name}\s*{{([^}}]+)}}", source).group(1)
            keys = re.findall(r"(\w+)(\??):\s*([\w\[\]]+);", block)
            required = {key for key, optional, _ in keys if not optional}
            self.assertEqual(required, set(spec["required"]))
            ts = {key: kind for key, _, kind in keys if key not in {"isManual", "isCompleted"}}
            wire = {key: {"gameId": "GameId", "category": "EventCategory",
                          "events": "GameEvent[]", "redeemCodes": "string[]"}.get(key, "string")
                    for key in spec["properties"]}
            self.assertEqual(ts, wire)

    def test_deterministic_coverage(self):
        payload = build(NOW)
        self.assertEqual(payload, build(datetime.fromisoformat("2026-12-26T09:00Z")))
        self.assertEqual(payload["schemaVersion"], "1.0.0")
        rows = payload["events"]
        self.assertEqual({r["gameId"] for r in rows}, set(GAMES))
        self.assertEqual({r["category"] for r in rows}, set(CATEGORIES))
        self.assertTrue(all("isCompleted" not in r and "isManual" not in r for r in rows))
        self.assertEqual(rows, build(NOW + timedelta(seconds=1))["events"])

    def test_fixtures_at_rollovers(self):
        for hour in range(24 * 7):
            now = NOW + timedelta(hours=hour)
            rows = build(now)["events"]
            shops = [r for r in rows if r["category"] == "shop"]
            self.assertEqual({e["gameId"] for e in shops}, {"fgo_cn", "azurlane_cn"})
            self.assertTrue(any(now < datetime.fromisoformat(e["endTime"]) < now + DAY
                                for e in shops))
            self.assertTrue(any(e["category"] == "event" and
                                datetime.fromisoformat(e["startTime"]) <= now <
                                datetime.fromisoformat(e["endTime"]) for e in rows))
            live = next(e for e in rows if e["category"] == "livestream")
            self.assertTrue(live["sourceUrl"].startswith("https://"))
            self.assertTrue(all(code.startswith("MOCK") for code in live["redeemCodes"]))
            maintenance = [datetime.fromisoformat(e["startTime"]) for e in rows
                           if e["category"] == "maintenance"]
            self.assertEqual({t.weekday() for t in maintenance}, {2, 3})
            self.assertTrue(all(now < t <= now + 7 * DAY for t in maintenance))

    def test_shop_survives_activity_close(self):
        events = build(NOW)["events"]
        for game in ("fgo_cn", "azurlane_cn"):
            main = next(e for e in events if e["gameId"] == game and e["category"] == "event")
            shop_id = main["id"].replace(":event:", ":shop:")
            shop = next(e for e in events if e["id"] == shop_id)
            self.assertEqual(shop["startTime"], main["startTime"])
            end = datetime.fromisoformat(main["endTime"])
            self.assertEqual(datetime.fromisoformat(shop["endTime"]), end + 7 * DAY)
            self.assertIn(shop, build(end)["events"])
            self.assertNotIn(shop, build(end + 7 * DAY)["events"])

    def test_reject_malformed_payloads(self):
        good = build(NOW)
        for invalid in [None, [], good | {"extra": 1}, good | {"schemaVersion": "1.1.0"},
                        good | {"generatedAt": "2026-12-26T09:00:00Z"},
                        good | {"events": {}}, good | {"events": good["events"] * 2}]:
            with self.subTest(case=type(invalid)), self.assertRaises(ValueError):
                validate(invalid)

    def test_reject_malformed_events(self):
        good = build(NOW)
        row = next(r for r in good["events"] if r["category"] == "event")
        for change in [
            {"id": ""}, {"gameId": "global"}, {"category": "unknown"}, {"title": 3},
            {"notes": None}, {"startTime": "2027-02-29T06:00:00+08:00"},
            {"endTime": None}, {"endTime": row["startTime"]}, {"endTime": "2027-01-01"},
            {"isManual": False}, {"isCompleted": True}, {"redeemCodes": ["ABC"]},
            {"category": "livestream", "redeemCodes": [1]}, {"redeemCodeDetails": []},
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate(good | {"events": [row | change]})
        with self.assertRaises(ValueError):
            validate(good | {"events": [{k: v for k, v in row.items() if k != "id"}]})

    def test_atomic_write_and_utf8(self):
        with TemporaryDirectory(dir=HERE) as folder:
            path = Path(folder) / "events.json"
            good = build(NOW)
            publish(good, path)
            before = path.read_bytes()
            self.assertFalse(before.startswith(b"\xef\xbb\xbf"))
            self.assertIn("超弦空间", before.decode("utf-8"))
            self.assertEqual(json.loads(before), good)
            with self.assertRaises(ValueError):
                publish(good | {"events": None}, path)
            with patch("generate.os.replace", side_effect=PermissionError), self.assertRaises(PermissionError):
                publish(build(NOW + DAY), path)
            self.assertEqual(path.read_bytes(), before)
            self.assertEqual(list(Path(folder).iterdir()), [path])
