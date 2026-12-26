"""Normalize a single public notice. No network, no inferred default deadlines."""
from dataclasses import dataclass
from datetime import datetime, timedelta
import re

from cycles import BEIJING, DAY

DATE = r"(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})日?"
TIME = r"(\d{1,2}):(\d{2})(?::(\d{2}))?"
POINT = DATE + r"\s*" + TIME
SPAN = re.compile(r"(?<!\d)" + POINT + r"\s*(?:至|到|[-~～—–－]+)\s*(?:" +
                  DATE + r"\s*)?" + TIME + r"(?!\d)")


@dataclass(frozen=True)
class Notice:
    key: str
    title: str
    kind: str
    text: str
    url: str
    year: int
    note: str = ""


def instant(year, month, day, hour, minute, second, *, closing=False):
    h, m, s = int(hour), int(minute), int(second or 0)
    if h == 24 and m == s == 0:
        return datetime(int(year), int(month), int(day), tzinfo=BEIJING) + DAY
    value = datetime(int(year), int(month), int(day), h, m, s, tzinfo=BEIJING)
    # Official game listings describe the final playable minute, e.g. 03:59.
    if closing and m == 59 and second is None:
        return value + timedelta(minutes=1)
    return value


def windows(text: str, year: int):
    for match in SPAN.finditer(text.replace("：", ":")):
        y, m, d, h, mm, s, ye, me, de, he, mme, se = match.groups()
        try:
            start = instant(y or year, m, d, h, mm, s)
            # Only infer New Year for a date range that explicitly crosses Dec/Jan.
            rollover = int(m) >= 10 and me and int(me) <= 3
            end = instant(ye or (int(y or year) + int(bool(rollover))),
                          me or m, de or d, he, mme, se, closing=True)
        except ValueError:
            continue
        if start < end:
            yield start, end


def parse_notice(game: str, source: Notice) -> list[dict]:
    spans = list(dict.fromkeys(windows(source.text, source.year)))
    # Repeated reward phases in one announcement do not redefine the main period.
    if source.kind != "gacha" or game != "hsr":
        spans = spans[:1]
    result = []
    for index, (start, end) in enumerate(spans, 1):
        split = game == "hsr" and source.kind == "gacha"
        suffix = f":pool{index}" if split else ""
        title = source.title + (f" · 第{index}组" if split else "")
        row = {"id": f"{game}:{source.kind}:{source.key}{suffix}",
               "gameId": game, "category": source.kind, "title": title,
               "startTime": start.isoformat(), "endTime": end.isoformat(),
               "sourceUrl": source.url}
        if source.note:
            row["notes"] = source.note
        result.append(row)
    return result
