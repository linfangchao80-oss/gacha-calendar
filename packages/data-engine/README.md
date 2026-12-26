# 国服活动数据引擎 · Task 1

客户端联调用。Python 3.12+，只用标准库，无需安装依赖、启动服务或联网。输出含虚构活动与无效测试码，请勿作为正式公告发布。

## 快速开始

在仓库根目录执行一条命令即可生成或更新数据。

```powershell
python -B -X utf8 packages/data-engine/generate.py
```

唯一交付文件为 `packages/data-engine/output/events.json`。按截止时间、开始时间和 ID 排序。每次运行读取一次当前时间，转换为北京时间，精确到秒。生成器先校验，再在输出目录写临时文件并用 `os.replace` 替换，校验或替换失败时保留上次文件。

运行单元测试（同样从仓库根目录执行）。

```powershell
python -B -X utf8 -m unittest discover -s packages/data-engine -v
```

测试只读对照 `packages/shared/src/types.ts`，检查字段、枚举和时间规则。写入测试在引擎目录内的临时目录进行，不覆盖联调文件。若已安装 PowerShell 7，可额外在引擎目录执行独立 JSON Schema 检查。

```powershell
$schema = python -B -X utf8 -c "import contract,json; print(json.dumps(contract.SCHEMA))"
Test-Json -Json (Get-Content -LiteralPath output/events.json -Raw -Encoding UTF8) -Schema $schema
```

## 时间与周期

`cycles.py` 的入口均接收带时区的 datetime。传入相同瞬间，结果不依赖系统时区。所有窗口均含起点、不含终点。公告写到 03:59 且下一期 04:00 开始时，按 04:00 计作上一期排他截止。

- `upcoming_resets(now)` 返回从当前时刻起 30 × 24 小时内的开期节点，每条携带完整的本期起止时间。
- `endgame_events(now)` 另外保留当前可挑战的期次，供客户端展示剩余时间。结束时间可超出窗口，禁止截断成第 30 天。
- `generate.build(now)` 合并周期与联调样例。相同输入可复现相同结果。ID 使用游戏、分类、玩法和期次日期，改期特例沿用名义期次。

| 玩法 | 国服推算基线 | 依据与复核点 |
| --- | --- | --- |
| 原神 | 幻想真境剧诗每月 1 日、深境螺旋每月 16 日，均为 04:00 | 项目指定月历，按自然月处理闰年及跨年 |
| 崩铁 | 2026-12-28 末日幻影、2027-01-11 虚构叙事、2027-01-25 混沌回忆，周一 04:00 | [4.8 版本公告](https://hsr.hoyoverse.com/zh-cn/news/168353)。每 14 天更新一项，各持续 42 天 |
| 绝区零 | 危局强袭战和式舆防卫战分别以 2026-12-18 和 12-25 周五 04:00 为锚点，各 14 天 | [3.4 公告](https://zzz.mihoyo.com/news/167568)确认危局首期提前到 12-02。仅移动该边界，后续按[危局分期](https://wikiwiki.jp/zenless/危局強襲戦)及[式舆分期](https://wikiwiki.jp/zenless/式輿防衛戦)推算 |
| 崩坏 3 | 超弦空间每周一、五 15:00 开启，分别于周三、日 22:00 截止 | [社区时间表](https://hoyobuild.com/en/hi3/tools/timers)。两段之间为结算空档 |

以上为周期推算，不能自动识别后续临时调整。版本更新时需复核基准日、轮换顺序和例外日期。跨历史版本的外推只用于算法测试。

## 1.0.0 联调边界

- `contract.py` 提供引擎输出的 JSON Schema 和离线校验器，额外检查合法日历时间、起止顺序、ID 唯一性。输出只使用 `schemaVersion`、`generatedAt`、`events`，不输出客户端本地字段或待审字段。
- `mock_events.py` 为八款游戏生成样例。`notes` 以“【模拟数据】”开头，ID 的第三段以 `mock-` 开头。仅用于联调，客户端业务逻辑请按契约字段处理。
- FGO 和碧蓝各有一组活动及同期开门、晚七天关闭的商店。另有两条紧急商店样例，一个在 04:00 关闭，另一个在 16:00 关闭，始终有至少一个不足 24 小时的截止样例。周三、周四各有一条未来维护。
- 前瞻的 `endTime` 表示直播结束。仅该类事件包含 `redeemCodes`，测试码截止时间写在 `notes` 中，`sourceUrl` 指向往期公告，仅用于跳转测试。维护只生成有预计结束时间的样例。
