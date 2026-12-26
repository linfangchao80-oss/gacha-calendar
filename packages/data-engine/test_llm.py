import json
from datetime import datetime
import unittest
from unittest.mock import Mock

from llm_parser import extract, LLMParser
from notices import Notice

NOW = datetime.fromisoformat("2026-12-26T18:00:00+08:00")
SOURCE = Notice("post-7", "前瞻直播", "livestream",
                "2026年12月26日19:30开播，2026年12月26日20:30结束，兑换码TESTCODE",
                "https://example.org/7", 2026)
ITEM = {"id": "zzz:livestream:post-7:llm1", "gameId": "zzz", "title": "前瞻直播",
        "category": "livestream", "startTime": "2026-12-26T19:30:00+08:00",
        "endTime": "2026-12-26T20:30:00+08:00", "redeemCodes": ["TESTCODE"]}


class ParserTests(unittest.TestCase):
    def test_no_key_no_network(self):
        post = Mock()
        self.assertEqual(LLMParser({}, post).parse("zzz", SOURCE, NOW), [])
        post.assert_not_called()

    def test_valid_model_response(self):
        post = Mock()
        post.return_value.status_code = 200
        post.return_value.json.return_value = {
            "choices": [{"message": {"content": "结果\n```json\n" + json.dumps([ITEM]) + "\n```"}}]}
        parser = LLMParser({"EVENTS_LLM_API_KEY": "test", "EVENTS_LLM_MODEL": "test",
                            "EVENTS_LLM_URL": "https://example.org/chat/completions"}, post)
        rows = parser.parse("zzz", SOURCE, NOW)
        self.assertEqual(rows[0]["sourceUrl"], SOURCE.url)
        self.assertEqual(rows[0]["redeemCodes"], ["TESTCODE"])
        self.assertFalse(post.call_args.kwargs["allow_redirects"])

    def test_invalid_json_and_untrusted_fields(self):
        for text in ["not json", "{}", "[", '[{"title":"a","title":"b"}]']:
            with self.assertRaises(ValueError):
                extract(text, "zzz", SOURCE, NOW)
        for change in ({"gameId": "hi3"}, {"title": 1}, {"category": "event"},
                       {"redeemCodes": ["FORGED"]}, {"redeemCodes": None},
                       {"endTime": "2026-12-26T21:30:00+08:00"}, {"isManual": False},
                       {"sourceUrl": "https://other.example.org"}, {"id": "wrong"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                extract(json.dumps([ITEM | change]), "zzz", SOURCE, NOW)

    def test_missing_end_never_sent(self):
        post = Mock()
        parser = LLMParser({"EVENTS_LLM_API_KEY": "test", "EVENTS_LLM_MODEL": "test",
                            "EVENTS_LLM_URL": "https://example.org/chat/completions"}, post)
        one_time = Notice("abc", "开播", "livestream", "12月29日20:00开播", SOURCE.url, 2026)
        self.assertEqual(parser.parse("zzz", one_time, NOW), [])
        post.assert_not_called()
