"""Deterministic tests. All writes stay inside a disposable engine subdirectory."""
from datetime import datetime, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, MagicMock

from adapters import ADAPTERS, Mooncell, AzurLane, resolve_update, maintenance_windows
from contract import GAMES, validate
from cycles import DAY
from generate import build, publish
from llm_parser import LLMParser
from notices import Notice, parse_notice, windows
from transport import PublicHttp
from update import update

NOW = datetime.fromisoformat("2026-12-26T18:00:00+08:00")
URL = "https://example.org/notice"
SPAN = "2026年12月24日11:00至2027年1月8日04:00"


def notice(key="one", text=SPAN):
    return Notice(key, "活动", "event", text, URL, 2026)


class Fake:
    def __init__(self, game, *entries):
        self.game, self.entries, self.calls = game, entries, 0

    def collect(self, http):
        self.calls += 1
        for item in self.entries:
            if isinstance(item, Exception):
                raise item
            yield item


class Updates(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory(dir=Path(__file__).resolve().parent)
        self.addCleanup(folder.cleanup)
        self.cache = Path(folder.name) / "cache"
        self.out = Path(folder.name) / "output/events.json"

    def run_at(self, *adapters, now=NOW, model=None):
        with self.assertLogs("events", level="INFO"):
            return update(now, adapters=adapters, output=self.out, cache=self.cache,
                          model=model or LLMParser({}))

    def test_partial_failure_does_not_destroy_cache(self):
        self.run_at(Fake("tot", notice("old"), notice("expired", "12月1日10:00~12月26日19:00")))
        cache = self.cache / "tot.json"
        original = cache.read_bytes()
        data, stats = self.run_at(Fake("tot", notice("partial"), TimeoutError()),
                                  Fake("ggz", notice()), now=NOW + DAY)
        self.assertEqual(stats, {"tot": ("fallback", 1), "ggz": ("live", 1)})
        self.assertEqual(cache.read_bytes(), original)
        self.assertEqual([r["id"] for r in data["events"] if r["gameId"] == "tot"], ["tot:event:old"])
        validate(json.loads(self.out.read_text(encoding="utf-8")))

    def test_cache_hit_then_expiry(self):
        adapter = Fake("tot", notice())
        first, _ = self.run_at(adapter)
        second, stats = self.run_at(adapter, now=NOW + timedelta(minutes=14))
        self.assertEqual(stats["tot"], ("cache", 1))
        self.assertEqual(first["events"], second["events"])
        self.assertEqual(adapter.calls, 1)
        self.run_at(adapter, now=NOW + timedelta(minutes=15))
        self.assertEqual(adapter.calls, 2)

    def test_bad_cache_falls_back_to_publication(self):
        self.run_at(Fake("tot", notice()))
        (self.cache / "tot.json").write_text("bad", encoding="utf-8")
        _, stats = self.run_at(Fake("tot"), Fake("ggz", notice()))
        self.assertEqual(stats["tot"], ("fallback", 1))

    def test_total_outage_preserves_last_file(self):
        self.run_at(Fake("tot", notice()))
        old = self.out.read_bytes()
        data, _ = self.run_at(Fake("tot", ValueError()), Fake("ggz"), now=NOW + DAY)
        self.assertIsNone(data)
        self.assertEqual(self.out.read_bytes(), old)

    def test_first_run_fails_closed(self):
        data, _ = self.run_at(Fake("tot", RuntimeError("403")))
        self.assertIsNone(data)
        self.assertFalse(self.out.exists())

    def test_mock_never_enters_production_fallback(self):
        publish(build(NOW), self.out)
        data, stats = self.run_at(Fake("genshin", TimeoutError()), Fake("ggz", notice()))
        self.assertEqual(stats["genshin"], ("missing", 0))
        self.assertFalse(any(":mock-" in r["id"] for r in data["events"]))
        self.assertTrue(any(r["category"] == "endgame" for r in data["events"]))

    def test_model_outage_does_not_discard_deterministic_rows(self):
        model = Mock(enabled=True)
        model.parse.side_effect = TimeoutError()
        _, stats = self.run_at(Fake("tot", notice(), notice("bad", "待定")), model=model)
        self.assertEqual(stats["tot"], ("live", 1))

    def test_malformed_and_duplicate_data_are_isolated(self):
        bad = Notice("one", " ", "event", SPAN, URL, 2026)
        data, stats = self.run_at(Fake("tot", bad), Fake("ggz", notice(), notice()),
                                  Fake("hi3", notice(), notice("one", "12月1日06:00~12月30日06:00")))
        self.assertEqual(stats, {"tot": ("missing", 0), "ggz": ("live", 1), "hi3": ("missing", 0)})
        validate(data)


class SourceTests(unittest.TestCase):
    def test_registry(self):
        self.assertCountEqual([a.game for a in ADAPTERS], GAMES)

    def test_cross_year_24h_and_minutes(self):
        for text in ("12月31日 10:00 ~ 12月31日 24:00", "2026/12/31 10:00 - 2026/12/31 23:59"):
            self.assertEqual(next(windows(text, 2026))[1].isoformat(), "2027-01-01T00:00:00+08:00")
        self.assertEqual(next(windows("12月31日10:00至1月1日11:00", 2026))[1].year, 2027)
        self.assertFalse(list(windows("12月1日 00:00~12月2日24:01", 2026)))
        self.assertFalse(list(windows("12月1日 00:00~维护", 2026)))

    def test_same_day_maintenance_only(self):
        plans = maintenance_windows([({"sTitle": "更新维护预告"},
                                      "2026/12/23 06:00 开始，预计需要5个小时。")])
        body, note = resolve_update("2026/12/23 4.8版本更新后 - 2027/02/01 03:59", plans)
        self.assertIn("预计", note)
        self.assertEqual(next(windows(body, 2026))[0].hour, 11)
        self.assertFalse(resolve_update("2026/12/24 4.8版本更新后", plans)[1])

    def test_mihoyo_channels(self):
        for adapter in ADAPTERS[:4]:
            with self.subTest(game=adapter.game):
                http = Mock()
                http.json.return_value = {"list": [
                    {"iInfoId": 17, "sTitle": "限时活动", "sContent": f"<p>{SPAN}</p>",
                     "dtStartTime": "2026-12-20 10:00:00"},
                    {"iInfoId": 18, "sTitle": "版本更新说明",
                     "sContent": "<p>2026/12/23 06:00开始，预计5个小时完成</p>",
                     "dtStartTime": "2026-12-16 10:00:00"}]}
                items = [r for n in adapter.collect(http) for r in parse_notice(adapter.game, n)]
                self.assertEqual([e["category"] for e in items], ["maintenance", "event"])
                self.assertEqual(items[1]["startTime"], "2026-12-24T11:00:00+08:00")
                self.assertTrue(items[1]["sourceUrl"].endswith("/17"))

    def test_ggz_detail_binding(self):
        adapter = next(a for a in ADAPTERS if a.game == "ggz")
        http = Mock()
        listing = {"event": [], "gach": [{"id": "7", "title": "祈愿", "time": "2026-12-21"}]}
        detail = {"id": "7", "title": "祈愿", "text": "<p>12月22日00:00~12月31日24:00</p>"}
        http.json.side_effect = [listing, detail, listing, detail | {"id": "8"}]
        row = parse_notice("ggz", next(adapter.collect(http)))[0]
        self.assertEqual(row["category"], "gacha")
        self.assertEqual(row["endTime"], "2027-01-01T00:00:00+08:00")
        with self.assertRaises(ValueError):
            list(adapter.collect(http))

    def test_themes_avoid_duplicate_character_ads(self):
        adapter = next(a for a in ADAPTERS if a.game == "tot")
        http = Mock()
        http.text.return_value = "".join(
            f'<a href="/moment/{n}"><span itemprop="name">{title}</span>'
            f'<div itemprop="text">{SPAN}</div></a>'
            for n, title in enumerate(["联动活动预告", "限时活动思绪【例】", "女神之影更新"]))
        self.assertEqual([n.kind for n in adapter.collect(http)], ["event", "gacha"])

    def test_mooncell_cn_only(self):
        http = Mock()
        http.text.side_effect = [
            '<div id="home-summons-container-cn"><a title="国服" href="/w/a"></a></div>'
            '<div id="home-summons-container-jp"><a title="日服" href="/w/b"></a></div>',
            '<script>{"wgArticleId":123}</script><div class="mw-parser-output">'
            '国服信息(使用北京时间) 开始时间 2026年12月10日(周四) 19:00 公告链接 '
            '日服信息(使用东京时间) 结束时间 2027年1月1日 23:59</div>']
        rows = list(Mooncell().collect(http))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].key, "moon-123")
        self.assertEqual(parse_notice("fgo_cn", rows[0]), [])

    def test_separate_shop_when_activity_end_unknown(self):
        http = Mock()
        http.text.side_effect = [
            '<a title="2026年12月16日10:00港区改建" href="/blhx/notice"></a>',
            '<div class="mw-parser-output">司令部将于12月16日10:00~16:00对以下港区改建'
            '1.开启限时大型活动「例」，活动时间2026年12月16日维护后~2027年1月7日维护'
            '兑换开放时间：2026年12月16日维护后~2027年1月13日23:59</div>']
        results = [r for n in AzurLane().collect(http) for r in parse_notice("azurlane_cn", n)]
        self.assertEqual([r["category"] for r in results], ["maintenance", "shop"])
        self.assertEqual(results[1]["endTime"], "2027-01-14T00:00:00+08:00")

    def test_rate_limit_and_denial(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.status_code = 429
        get = Mock(return_value=response)
        wait = Mock()
        http = PublicHttp(get=get, wait=wait, clock=lambda: 4)
        for url in (URL, URL, "https://other.example.org/"):
            with self.assertRaisesRegex(RuntimeError, "429"):
                http.text(url)
        self.assertEqual(get.call_count, 3)
        wait.assert_called_once_with(1.0)

    def test_invalid_upstream_response(self):
        http = PublicHttp()
        http.text = Mock(return_value='{"retcode":-1,"data":{}}')
        with self.assertRaises(ValueError):
            http.json(URL)
        http.text = Mock(return_value="<html>verification required</html>")
        with self.assertRaises(ValueError):
            http.json(URL)
