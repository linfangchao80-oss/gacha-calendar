"""Offline CN schedules. All intervals are half-open, in Beijing time."""
from calendar import monthrange
from datetime import datetime, timedelta, timezone
from collections.abc import Iterator

BEIJING = timezone(timedelta(hours=8), "UTC+08")
DAY = timedelta(days=1)
HORIZON = 30 * DAY


def beijing(instant: datetime) -> datetime:
    if instant.utcoffset() is None:
        raise ValueError("传入时间必须包含时区")
    return instant.astimezone(BEIJING)


def month_start(instant: datetime, day: int) -> datetime:
    """Most recent 04:00 boundary on day 1 or 16, including now."""
    point = instant.replace(day=day, hour=4, minute=0, second=0, microsecond=0)
    if point > instant:
        point = (point.replace(day=1) - DAY).replace(day=day)
    return point


def monthly(now: datetime, stop: datetime, day: int) -> Iterator[tuple[datetime, datetime]]:
    start = month_start(now, day)
    while start < stop:
        end = start + monthrange(start.year, start.month)[1] * DAY
        yield start, end
        start = end


# Nominal cycle -> announced start. Keep later cycles on their original grid.
DEADLY_CHANGES = {
    datetime(2026, 12, 4, 4, tzinfo=BEIJING): datetime(2026, 12, 2, 4, tzinfo=BEIJING),
}


def periodic(now: datetime, stop: datetime, anchor: datetime, days: int,
             changes: dict[datetime, datetime] | None = None,
             duration: timedelta | None = None) -> Iterator[tuple[datetime, datetime, datetime]]:
    """Return nominal identity, actual opening and exclusive close."""
    changes = changes or {}
    period = days * DAY
    # Adjacent periods cover an early opening or an extended preceding season.
    nominal = anchor + ((now - anchor) // period - 1) * period
    while nominal < stop + period:
        start = changes.get(nominal, nominal)
        following = nominal + period
        end = start + duration if duration else changes.get(following, following)
        if start < stop and end > now:
            yield nominal, start, end
        nominal = following


def endgame_events(instant: datetime) -> list[dict]:
    """All playable intervals intersecting [instant, instant + 30 days)."""
    now = beijing(instant)
    stop = now + HORIZON
    events = []

    def add(game, mode, title, start, end, identity):
        events.append({
            "id": f"{game}:endgame:{mode}:{identity:%Y%m%d}",
            "gameId": game, "category": "endgame",
            "title": f"{title} · {start:%m月%d日}开启",
            "startTime": start.isoformat(), "endTime": end.isoformat(),
            "notes": "国服周期推算，时间为北京时间。临时调整以游戏公告为准。",
        })

    for day, mode, title in [(1, "theater", "幻想真境剧诗"), (16, "abyss", "深境螺旋")]:
        for start, end in monthly(now, stop, day):
            add("genshin", mode, title, start, end, start)

    # One of three modes refreshes every 14 days. Each remains open for 42.
    hsr = datetime(2026, 12, 28, 4, tzinfo=BEIJING)
    for i, (mode, title) in enumerate([
        ("apocalyptic", "末日幻影"), ("fiction", "虚构叙事"), ("chaos", "混沌回忆")
    ]):
        for key, start, end in periodic(now, stop, hsr + i * 14 * DAY, 42):
            add("hsr", mode, title, start, end, key)

    for day, mode, title, changes in [
        (18, "deadly", "危局强袭战", DEADLY_CHANGES),
        (25, "shiyu", "式舆防卫战 · 剧变节点", None),
    ]:
        anchor = datetime(2026, 12, day, 4, tzinfo=BEIJING)
        for key, start, end in periodic(now, stop, anchor, 14, changes):
            add("zzz", mode, title, start, end, key)

    # Monday/Friday 15:00 -> Wednesday/Sunday 22:00. Settlement is excluded.
    for day in (21, 25):
        anchor = datetime(2026, 12, day, 15, tzinfo=BEIJING)
        for key, start, end in periodic(now, stop, anchor, 7, duration=timedelta(hours=55)):
            add("hi3", "superstring", "超弦空间", start, end, key)

    return sorted(events, key=lambda e: (e["startTime"], e["id"]))


def upcoming_resets(instant: datetime) -> list[dict]:
    """Only the openings inside the 30-day window, including an exact hit."""
    now = beijing(instant)
    return [e for e in endgame_events(now) if datetime.fromisoformat(e["startTime"]) >= now]
