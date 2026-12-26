# 国服活动数据引擎 · 契约 1.0.0

## Task 2 真实数据入口

在仓库根目录运行。博物馆主机已有引擎独立虚拟环境。下列命令只需第一行即可生成正式数据，第二行用于跑测试。

```powershell
& .\packages\data-engine\.venv\Scripts\python.exe -B -X utf8 packages/data-engine/update.py
& .\packages\data-engine\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s packages/data-engine -v
```

首次安装可在引擎目录执行 `python -m venv .venv`，再执行 `python -m pip --python .venv install -r requirements.txt`。使用 Python 3.12。生产入口是 `update.py`，加 `--refresh` 可强制联网，仍启用失败回退。**不要在正式更新时运行 `generate.py`**，它会用联调快照替换同一文件。

### 数据流与恢复

1. `transport.py` 对每个主机的请求开始时间至少间隔 1 秒。只取公开 HTTPS，禁止跳转。连接与读取超时分别为 4 秒、8 秒，设响应体上限。非 200、风控页、上游错误码和解析失败由所属游戏处理，不尝试绕过风控。
2. `adapters.py` 中的 `ScraperAdapter.collect(http)` 输出公告。下表列出目前的源和覆盖范围。公告列表有条数限制，图片内文字、未披露的时间以及历史全量数据不在当前采集范围内。

| 游戏 | 来源 | 提取范围 |
| --- | --- | --- |
| 原神、崩铁、绝区零、崩坏 3 | 四个游戏官网的公开内容频道 | 各取最近 30 条，解析正文时间，崩铁不同跃迁时间段分组 |
| 未定事件簿 | [TapTap 官方帖子](https://www.taptap.cn/app/172095/topic?type=official) | 首屏活动与女神之影，过滤重复的单张思绪介绍 |
| 崩坏学园 2 | [官网公告](https://www.benghuai.com/news/) | 活动、祈愿各取前四条候选，跳过问卷 |
| FGO 国服 | [Mooncell](https://fgo.wiki/w/首页) | 仅首页国服活动和国服卡池，各至多十条，只读详情页北京时间段 |
| 碧蓝航线国服 | [碧蓝海事局](https://wiki.biligame.com/blhx/首页) | 首页至多三份港区改建公告，分离活动和商店兑换时间 |

3. `notices.py` 按北京时间处理跨年、24:00 和最后可用分钟。公告中仅精确到分钟且以 :59 结束的时间按该分钟可用处理，下一分钟作为排他截止。若只写“更新后”，仅可用同日公告的预计维护计划推算开服，在 `notes` 标明。截止未定、只有开播时刻等不完整记录不生成占位时间，日志列出待复查来源。只发布未过期公告，周期算法另行覆盖 30 天窗口。
4. `update.py` 每款游戏在 `.cache/<gameId>.json` 保存独立、已校验的 1.0.0 快照，15 分钟内优先复用。中途失败、没有有效记录或同 ID 数据冲突时，丢弃该游戏半成品，保留旧快照中未过期的记录。缓存缺失或损坏时再查上次正式输出，排除 Mock 与旧周期。日志中 live、cache、fallback、missing 分别表示实时、短期缓存、回退、没有可用数据。单游戏成功时以该次完整批次替换旧批次。
5. 所有来源失败且无新鲜缓存时返回退出码 1，保留旧输出和旧时间戳。否则合并原有 `cycles.py` 结果，严格校验后原子替换 `output/events.json`。顶层 `generatedAt` 只反映组包时间，单游戏最近成功时间见各缓存。临时运行器如需跨次回退，须恢复缓存或上次正式输出。

### 可选 LLM 解析器

`llm_parser.py` 支持传入纯文本公告 `Notice`，由 `LLMParser.parse(game, notice, now)` 返回标准事件数组。默认关闭。启用需同时在进程环境中设置 `EVENTS_LLM_API_KEY`、`EVENTS_LLM_URL`（完整 HTTPS Chat Completions 兼容地址）及 `EVENTS_LLM_MODEL`。不要把密钥写入仓库。

仅在规则未提取到区间且原文有两处明确时间时调用，每次执行最多 4 次。会向配置的服务发送公开公告标题、最多 6000 字的正文及必要的游戏、分类、来源标识与年份。支持裸 JSON 数组或单个 Markdown 代码块。拒绝未知字段、重复键、错误 ID、非原文时间与伪造兑换码，使用 Pydantic 严格类型和现有契约双重检查。失败仅跳过相应解析，链接始终取自适配器。

---

## Task 1 离线模拟数据

客户端联调用。Python 3.12+，只用标准库，无需安装依赖、启动服务或联网。输出含虚构活动与无效测试码，请勿作为正式公告发布。

### 生成联调快照

在仓库根目录执行一条命令即可生成或更新数据。

```powershell
python -B -X utf8 packages/data-engine/generate.py
```

唯一交付文件为 `packages/data-engine/output/events.json`。按截止时间、开始时间和 ID 排序。每次运行读取一次当前时间，转换为北京时间，精确到秒。生成器先校验，再在输出目录写临时文件并用 `os.replace` 替换，校验或替换失败时保留上次文件。

仅运行不依赖第三方包的 Task 1 单元测试（同样从仓库根目录执行）。

```powershell
python -B -X utf8 -m unittest discover -s packages/data-engine -p test_cycles.py -v
python -B -X utf8 -m unittest discover -s packages/data-engine -p test_engine.py -v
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

## GitHub 仓库启用步骤与最终 `events.json` 访问链接格式

### 首次启用

1. 在**公开仓库**的默认分支中包含 `.github/workflows/update-events.yml`、`packages/data-engine/` 的源代码与依赖清单，以及 `packages/shared/src/types.ts`。工作流使用标准 `ubuntu-24.04` 和 Python 3.12，公开仓库的标准托管运行器[免计费](https://docs.github.com/en/actions/concepts/billing-and-usage)。无需自建服务。私有仓库的原始文件链接无法免鉴权使用。
2. 在 **Settings → Actions → General** 中启用 Actions，允许官方 checkout、setup-python、github-script。发布任务给内置 `GITHUB_TOKEN` 申请 `contents: write`，请确认组织策略和分支规则允许自动创建、更新 `data`。不需要个人访问令牌。保留 `data` 作为专用数据分支，勿设为默认分支。首次运行无需预建分支。
3. 在 **Actions → Update game events → Run workflow** 选择默认分支，首次建议勾选 `refresh`。此选项绕过 15 分钟缓存，仍保留失败降级。其他分支上的手动运行会跳过发布。无需配置 LLM，默认不产生模型费用。如需启用，将 `EVENTS_LLM_API_KEY` 存为 Actions Secret，`EVENTS_LLM_URL` 和 `EVENTS_LLM_MODEL` 存为 Actions Variables。启用后可能产生模型服务费用。
4. 等待运行成功，检查日志中每款游戏的状态和最后的发布地址。用未登录浏览器打开 RAW 链接，核对 `schemaVersion` 为 `1.0.0`、`generatedAt` 已更新且 `events` 非空。将链接填入客户端设置，或构建时使用仓库变量 `EVENTS_JSON_URL` / 本地变量 `VITE_EVENTS_URL`。无需开启 GitHub Pages。

### 定时、缓存与失败保护

- `17 */4 * * *` 使用 UTC，对应北京时间每天 00:17、04:17、08:17、12:17、16:17、20:17。定时任务使用默认分支，繁忙时可能延后。公开仓库长期不活跃时，请检查 Actions 中的[定时工作流启用状态](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)。
- 每次从 `data` 同一版本读取上次输出与 `packages/data-engine/.cache/<gameId>.json`。单款失败优先沿用该游戏未过期记录，缓存缺失时使用上次输出。首次运行尚无历史数据的游戏可能暂缺。全部来源不可用且没有新鲜缓存时，或测试、校验失败时，不更新分支。
- 初次发布创建无父提交的独立 `data` 历史。此后仅向该分支非强制更新，一次发布同时包含校验通过的快照与各游戏有效缓存。缓存与输出在公开仓库中均为公开数据，只包含日程契约字段。不会发布密钥、虚拟环境、公告原文或整个工作目录。

### 客户端访问链接

将 `<owner>` 和 `<repo>` 换成实际的 GitHub 用户名或组织名、仓库名。以下路径与桌面端及安卓端预置模板一致。

**GitHub RAW 主地址**

```text
https://raw.githubusercontent.com/<owner>/<repo>/data/packages/data-engine/output/events.json
```

**jsDelivr 备用地址**

```text
https://cdn.jsdelivr.net/gh/<owner>/<repo>@data/packages/data-engine/output/events.json
```

国内访问 RAW 不稳定时可在客户端切换至备用地址。[jsDelivr](https://www.jsdelivr.com/) 的分支缓存可能延迟刷新，实际可用性取决于所在网络。比较两端的 `generatedAt` 可判断是否命中旧缓存。
