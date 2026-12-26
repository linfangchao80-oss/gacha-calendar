"""Real-data entry point. Only a validated snapshot can replace output/events.json."""
import argparse
import json
import logging
from datetime import datetime, timedelta
from pathlib import Path

from adapters import ADAPTERS, ScraperAdapter
from contract import GAMES, VERSION, validate
from cycles import BEIJING, beijing, endgame_events
from generate import OUTPUT, publish
from llm_parser import LLMParser
from notices import parse_notice
from transport import PublicHttp

CACHE = Path(__file__).resolve().parent / ".cache"
LOG = logging.getLogger("events")


def payload(now, events):
    result = {"schemaVersion": VERSION, "generatedAt": now.isoformat(), "events": events}
    validate(result)
    return result


def snapshot(path):
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        validate(data)
        return data
    except (ValueError, OSError, KeyError, TypeError):
        LOG.warning("忽略无效快照 %s", path.name)
        return None


def usable(row, game, now):
    return (row["gameId"] == game and row["id"].startswith(game + ":" + row["category"] + ":")
            and row["category"] != "endgame" and row["endTime"] > now.isoformat()
            and row.get("sourceUrl", "").startswith("https://")
            and ":mock-" not in row["id"] and "【模拟数据】" not in row.get("notes", ""))


def previous_rows(game, now, cached, previous):
    for data in (cached, previous):
        if data:
            rows = [r for r in data["events"] if usable(r, game, now)]
            if rows:
                return rows
    return []


def collect(adapter: ScraperAdapter, http, model, now):
    game = adapter.game
    rows = {}
    count = skipped = 0
    for notice in adapter.collect(http):
        count += 1
        parsed = parse_notice(game, notice)
        if not parsed and model.enabled:
            try:
                parsed = model.parse(game, notice, now)
            except Exception as exc:
                LOG.warning("%s %s LLM 跳过 (%s)", game, notice.key, type(exc).__name__)
        if not parsed:
            skipped += 1
            LOG.info("%s 待复查 %s %s", game, notice.key, notice.url)
            continue
        payload(now, parsed)
        for row in parsed:
            if not usable(row, game, now):
                continue
            if row["id"] in rows and row != rows[row["id"]]:
                raise ValueError("conflicting ID")
            rows[row["id"]] = row
    LOG.info("%s 候选 %d，时间不完整或不确定 %d", game, count, skipped)
    if not rows:
        raise ValueError("no usable events")
    return list(rows.values())


def update(instant, *, adapters=ADAPTERS, output=OUTPUT, cache=CACHE, http=None,
           model=None, ttl=timedelta(minutes=15)):
    """On total failure keep the published file byte-for-byte, including its timestamp."""
    now = beijing(instant).replace(microsecond=0)
    http = http or PublicHttp()
    model = model or LLMParser()
    previous = snapshot(output)
    combined = endgame_events(now)
    statuses = {}
    fresh = 0
    for adapter in adapters:
        game = adapter.game
        if game not in GAMES or game in statuses:
            raise ValueError("invalid adapter registry")
        target = cache / (game + ".json")
        cached = snapshot(target)
        fallback = previous_rows(game, now, cached, previous)
        age = now - datetime.fromisoformat(cached["generatedAt"]) if cached else None
        if (cached and age is not None and timedelta(0) <= age < ttl and fallback
                and all(usable(e, game, now) for e in cached["events"]) and cached["events"]):
            status, rows = "cache", fallback
        else:
            try:
                rows = collect(adapter, http, model, now)
                data = payload(now, rows)
            except Exception as exc:
                # A failed page invalidates this game's partial batch, never its cache.
                status, rows = ("fallback" if fallback else "missing"), fallback
                LOG.warning("%s 抓取失败 (%s)；保留 %d 条", game, type(exc).__name__, len(rows))
            else:
                status = "live"
                try:
                    publish(data, target)
                except (OSError, ValueError) as exc:
                    LOG.warning("%s 缓存写入失败 (%s)", game, type(exc).__name__)
        if status in ("live", "cache"):
            fresh += 1
        statuses[game] = (status, len(rows))
        combined.extend(rows)
        LOG.info("%s %s %d", game, status, len(rows))

    if not fresh:
        LOG.error("全部来源不可用，未改写输出")
        return None, statuses
    combined.sort(key=lambda r: (r["endTime"], r["startTime"], r["id"]))
    data = payload(now, combined)
    publish(data, output)
    return data, statuses


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="更新八款国服游戏日程")
    parser.add_argument("--refresh", action="store_true", help="跳过短期缓存，保留失败回退")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    client = PublicHttp()
    llm = LLMParser()
    LOG.info("LLM %s", "enabled" if llm.enabled else "disabled")
    result, stats = update(datetime.now(BEIJING), http=client, model=llm,
                           ttl=timedelta(minutes=0 if args.refresh else 15))
    if result is None:
        raise SystemExit(1)
    print(f"{result['generatedAt']} | {len(result['events'])} 条 | 公告请求 {client.requests} 次")
    print(OUTPUT)
