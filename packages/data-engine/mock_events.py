"""Fictional CN fixtures for UI work. Dates move only at scenario boundaries."""
from datetime import datetime, timedelta

from cycles import DAY, beijing


def mock_events(instant: datetime) -> list[dict]:
    now = beijing(instant)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    monday = today - now.weekday() * DAY
    events = []

    def add(game, category, key, title, start, end, note, codes=None, source=None):
        event = {
            "id": f"{game}:{category}:mock-{key}:{start:%Y%m%d}",
            "gameId": game, "category": category, "title": title,
            "startTime": start.isoformat(), "endTime": end.isoformat(),
            "notes": "【模拟数据】" + note,
        }
        if codes is not None:
            event["redeemCodes"] = codes
        if source is not None:
            event["sourceUrl"] = source
        events.append(event)

    # Anchor each campaign independently. Crossing Monday cannot move a live event.
    anchor = datetime(2026, 12, 16, 18, tzinfo=now.tzinfo)
    for game, kind, key, title, days, note in [
        ("genshin", "event", "lantern", "风花寄远 · 逐灯寻迹", 18,
         "完成巡游挑战，收集风花印章兑换原石与限定摆设。"),
        ("hsr", "gacha", "warp", "角色活动跃迁 · 星海回响", 21,
         "限定五星角色跃迁概率提升，结束后切换至下一期跃迁。"),
        ("zzz", "event", "arcade", "金手指 · 街机狂欢周", 14,
         "前往六分街电玩店，完成双人挑战领取菲林。"),
        ("hi3", "gacha", "supply", "角色补给 · 霜华映刃", 14,
         "限定角色补给开放，同期开放推荐装备补给。"),
        ("tot", "event", "letters", "未名夜话 · 冬日来信", 16,
         "完成每日调查，解锁四段专属剧情与活动徽章。"),
        ("ggz", "event", "campus", "学园祭 · 雪夜大作战", 15,
         "挑战积分关卡，领取限定看板与共鸣材料。"),
        ("fgo_cn", "event", "chaldea", "迦勒底冬日祭 · 星灯巡礼", 18,
         "主线分阶段开放，通关自由关卡收集星灯。"),
        ("azurlane_cn", "event", "harbor", "大型海域活动 · 雾港回声", 14,
         "攻略活动海域，累计港口情报解锁阶段奖励。"),
    ]:
        period = days * DAY
        opening = anchor + ((now - anchor) // period) * period
        add(game, kind, key, title, opening, opening + period, note)
        if game in {"fgo_cn", "azurlane_cn"}:
            # Keep the previous shop for its full grace period across campaign rollover.
            for opened in (opening - period, opening):
                close = opened + period + 7 * DAY
                if close > now:
                    add(game, "shop", key, f"{title} · 兑换商店", opened, close,
                        "商店与活动同步开放，关卡关闭后仍可兑换七天。")

    # Stagger deadlines by twelve hours. At least one shop is always urgent.
    for game, key, name, hour in [
        ("fgo_cn", "clock", "时钟塔的冬假", 4),
        ("azurlane_cn", "ocean", "远洋航迹", 16),
    ]:
        close = today.replace(hour=hour)
        if close <= now:
            close += DAY
        add(game, "shop", key, f"{name} · 商店兑换截止", close - 21 * DAY, close,
            "活动关卡已关闭，剩余代币仍可兑换。请在商店关闭前领取奖励。")

    for game, title, weekday, hour, hours in [
        ("hsr", "版本更新 · 列车停服维护", 2, 6, 5),
        ("azurlane_cn", "港区例行维护", 3, 9, 6),
    ]:
        start = monday.replace(hour=hour) + weekday * DAY
        if start <= now:
            start += 7 * DAY
        add(game, "maintenance", "weekly", title, start, start + timedelta(hours=hours),
            "维护期间暂时无法登录，结束时间为预计值。")

    live = today.replace(hour=19, minute=30)
    if now >= live + timedelta(hours=1):
        live += DAY
    expiry = (live + DAY).replace(hour=12, minute=0)
    add("genshin", "livestream", "preview", "新版本前瞻特别节目",
        live, live + timedelta(hours=1),
        f"测试码不可兑换。模拟有效期至北京时间 {expiry:%Y-%m-%d %H:%M}，与直播结束时间不同。"
        "链接仅供测试跳转至往期公告。",
        ["MOCKWIND2026", "MOCKSTAR8888", "MOCKTEA12345"],
        source="https://ys.mihoyo.com/main/m/news/detail/167571")
    return events
