"""Executable schema for the data-engine subset of EventsPayload 1.0.0."""
from datetime import datetime
import re

VERSION = "1.0.0"
GAMES = ("genshin", "hsr", "zzz", "hi3", "tot", "ggz", "fgo_cn", "azurlane_cn")
CATEGORIES = ("gacha", "event", "shop", "endgame", "maintenance", "livestream")
TIME_PATTERN = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\+08:00$"
TIME = {"type": "string", "pattern": TIME_PATTERN}
TEXT = {"type": "string", "pattern": r"\S"}
EVENT = {
    "type": "object", "additionalProperties": False,
    "required": ["id", "gameId", "title", "category", "startTime", "endTime"],
    "properties": {
        "id": TEXT, "gameId": {"enum": list(GAMES)}, "title": TEXT,
        "category": {"enum": list(CATEGORIES)}, "startTime": TIME, "endTime": TIME,
        "sourceUrl": TEXT, "bannerUrl": TEXT, "notes": TEXT,
        "redeemCodes": {"type": "array", "items": TEXT, "minItems": 1},
    },
    "if": {"required": ["redeemCodes"]},
    "then": {"properties": {"category": {"const": "livestream"}}},
}
SCHEMA = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object", "additionalProperties": False,
    "required": ["schemaVersion", "generatedAt", "events"],
    "properties": {
        "schemaVersion": {"const": VERSION}, "generatedAt": TIME,
        "events": {"type": "array", "items": EVENT},
    },
}


def check_object(obj, schema, path):
    if not isinstance(obj, dict):
        raise ValueError(f"{path} 必须是对象")
    missing = set(schema["required"]) - obj.keys()
    extra = obj.keys() - schema["properties"].keys()
    if missing or extra:
        raise ValueError(f"{path} 缺少 {sorted(missing)}，多余 {sorted(extra)}")


def timestamp(value, path):
    if not isinstance(value, str) or not re.fullmatch(TIME_PATTERN, value):
        raise ValueError(f"{path} 必须使用 ISO 8601 秒精度和 +08:00")
    try:
        return datetime.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"{path} 日期或时间无效") from exc


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def validate(payload):
    """Validate the wire shape plus real dates, ordered intervals and stable IDs."""
    check_object(payload, SCHEMA, "$")
    if payload["schemaVersion"] != VERSION:
        raise ValueError("schemaVersion 必须为 1.0.0")
    timestamp(payload["generatedAt"], "generatedAt")
    if not isinstance(payload["events"], list):
        raise ValueError("events 必须是数组")

    ids = set()
    for i, row in enumerate(payload["events"]):
        path = f"events[{i}]"
        check_object(row, EVENT, path)
        for key, value in row.items():
            rule = EVENT["properties"][key]
            if rule is TEXT and not nonempty(value):
                raise ValueError(f"{path}.{key} 必须是非空字符串")
            if "enum" in rule and value not in rule["enum"]:
                raise ValueError(f"{path}.{key} 不在契约枚举中")
        start = timestamp(row["startTime"], f"{path}.startTime")
        end = timestamp(row["endTime"], f"{path}.endTime")
        if start >= end:
            raise ValueError(f"{path} 结束时间必须晚于开始时间")
        if row["id"] in ids:
            raise ValueError(f"{path} ID 重复 {row['id']}")
        ids.add(row["id"])
        if "redeemCodes" in row:
            codes = row["redeemCodes"]
            if (row["category"] != "livestream" or not isinstance(codes, list)
                    or not codes or not all(map(nonempty, codes))):
                raise ValueError(f"{path}.redeemCodes 仅直播可用，须为非空字符串数组")
