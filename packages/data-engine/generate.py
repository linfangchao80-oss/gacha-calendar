"""One-command, dependency-free Task 1 build. No network or local-time assumptions."""
from datetime import datetime
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from contract import CATEGORIES, GAMES, VERSION, validate
from cycles import BEIJING, beijing, endgame_events
from mock_events import mock_events

OUTPUT = Path(__file__).resolve().parent / "output" / "events.json"


def build(instant: datetime) -> dict:
    now = beijing(instant).replace(microsecond=0)
    events = endgame_events(now) + mock_events(now)
    events.sort(key=lambda e: (e["endTime"], e["startTime"], e["id"]))
    payload = {"schemaVersion": VERSION, "generatedAt": now.isoformat(), "events": events}
    validate(payload)
    if {e["gameId"] for e in events} != set(GAMES):
        raise ValueError("联调数据缺少游戏")
    if {e["category"] for e in events} != set(CATEGORIES):
        raise ValueError("联调数据缺少分类")
    return payload


def publish(payload: dict, path: Path = OUTPUT) -> None:
    """Validate before touching the destination. Replace only a complete file."""
    validate(payload)
    data = (json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
    if path.parent.is_symlink() or path.parent.is_junction() or path.is_symlink():
        raise ValueError("拒绝向链接目录或文件写入")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = NamedTemporaryFile(dir=path.parent, prefix=".events-", delete=False)
    staged = Path(tmp.name)
    try:
        with tmp:
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
        os.replace(staged, path)
    finally:
        staged.unlink(missing_ok=True)


if __name__ == "__main__":
    result = build(datetime.now(BEIJING))
    publish(result)
    print(f"{result['generatedAt']} | schema {VERSION} | {len(result['events'])} 条 | "
          f"{len(GAMES)} 款游戏 | {len(CATEGORIES)} 种分类 | 含模拟数据")
    print(OUTPUT)
