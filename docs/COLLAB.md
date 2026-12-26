# 双 Agent 协作状态与接口同步日志（COLLAB）

> **维护者**：主程（客户端与总架构负责人）
> **最后更新**：2026-12-26（UTC+8）
> **当前阶段**：**Phase 4（安卓 APK 构建与云端打包配置）已完成** — 全 4 阶段交付完毕：Capacitor 6 Android 工程与权限、生产远端数据源模板、`.github/workflows/build-android.yml` 云端打包流与 `docs/ANDROID_BUILD.md` 已全部就绪；55 条真实抓取事件校验零报错，`types.ts` 始终维持 `1.0.0` 原样不动。

---

## 1. 当前进度总览

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 1：立项初始化与契约落盘 | **已完成** | 目录初始化、`git init`、`packages/shared/src/types.ts`（`1.0.0`）落盘、`packages/data-engine/` 空置 |
| 契约交叉审查（`docs/REVIEW.md`） | **已完成并拍板（方案 A）** | 经项目负责人确认：维持 `1.0.0` 原样不动，所有 `1.0.0` 语义与校验共识已写入本文档第 4 节 |
| Phase 2：双端 MVP UI | **已验收通过** | 双端自适应 UI、IndexedDB 分表存储、运行时校验与 41 条真实事件直读联调通过 |
| Phase 3：全平台提醒与防杀后台 | **已验收通过** | 接入 `@capacitor/local-notifications`（3 级通道、分离权限与精确闹钟降级、稳定 32 位 ID 差异对账、前台恢复）、`.ics`（`Asia/Shanghai` + `VALARM`）、6 类 Webhook 测试与 `@capacitor/preferences` 微件共享层 |
| Phase 4：安卓 APK 构建 | **已完成（待验收）** | 已初始化 `apps/client/android/`（含完整通知/精确闹钟/开机广播权限与可选 Release 签名配置）、完善生产端远端 `events.json` 模板与离线兜底、新增 `.github/workflows/build-android.yml` 及 `docs/ANDROID_BUILD.md` |

---

## 2. 本机环境与编码注意事项（给数据引擎负责人）

- **项目根目录**：`E:\工作区\gacha-calendar`
- **本机已安装运行时**：
  - **Python**：`3.12.10`（`C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe`）
  - **Node.js**：`v27.0.0-alpha.0.1.0` / `npm 12.2.2`（包管理采用原生 `npm workspaces`）
  - **Git**：`2.56.1.windows.1`
- **中文路径与 UTF-8 强约束**：
  - 本项目位于含中文的目录路径（`E:\工作区\gacha-calendar`）下，Windows 默认代码页可能为 GBK/CP936。
  - **所有脚本、文件读写与终端输出必须显式指定 UTF-8（无 BOM）编码**：Python 侧统一使用 `encoding="utf-8"`、`json.dump(..., ensure_ascii=False)`，运行脚本建议启用 `PYTHONUTF8=1` 或 `python -X utf8`；PowerShell 侧显式设定 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`。
- **Python 虚拟环境与依赖隔离**：
  - 根目录 `package.json` 的 `workspaces` 已精确限定为 `["apps/*", "packages/shared"]`（未使用 `"packages/*"` 通配符），彻底隔离 `packages/data-engine/`。
  - 数据引擎负责人可在 `packages/data-engine/` 下独立创建 Python `.venv`（根目录 `.gitignore` 已忽略 `.venv/`、`venv/`、`__pycache__/`、`*.pyc`、`.pytest_cache/` 等文件）。

---

## 3. 同机双 Agent 协作红线与目录所有权

| 角色 | 拥有目录 / 文件（可写） | 禁止修改目录 / 文件（只读或不触碰） | 特殊约定 |
| --- | --- | --- | --- |
| **主程（客户端与架构）** | 根目录配置、`apps/`、`packages/shared/`、`docs/COLLAB.md` | `packages/data-engine/`、`.github/workflows/`、`docs/REVIEW.md` | **全仓唯一 Git 操作者**；前端开发服务器固定端口 `5173` |
| **数据引擎负责人** | `packages/data-engine/`、`.github/workflows/`、`docs/REVIEW.md` | 根目录配置、`apps/`、`packages/shared/`、`docs/COLLAB.md` | **不执行 `git commit` / `git checkout` 等 Git 写操作**；契约调整建议统一写于 `docs/REVIEW.md` |

---

## 4. 唯一数据契约与 `1.0.0` 语义共识（已对齐 `docs/REVIEW.md`）

- **唯一真相来源（Single Source of Truth）**：`packages/shared/src/types.ts`（当前已拍板维持 **`1.0.0`** 原样不变）。
  - 任何字段增删或枚举变更须经项目负责人批准，由主程更新 `packages/shared/src/types.ts` 并在第 6 节登记。
  - `docs/REVIEW.md` 中提出的 `parentEventId`、`redeemCodeDetails` 暂作为 `1.1.0` 候选提案留待 Phase 3 前评估；`endStatus` + `endTime: null` 留待未来主版本（`2.0.0`）。
- **数据文件输出路径**：`packages/data-engine/output/events.json`
  - UTF-8（无 BOM）JSON，顶层匹配 `EventsPayload`；客户端开发期（Vite 端口 `5173`）仅单文件映射到该路径，**严禁客户端运行爬虫**。

### 4.1 事件身份（`id`）与改期规范
- **推荐格式**：`<gameId>:<category>:<来源活动键或玩法期号>`；同一公告拆出多个卡池时追加池标识（如 `<gameId>:gacha:<key>:pool1`）。
- **稳定性原则**：标题文案、抓取时间、以及可能变更的截止时间**不得**参与 `id` 构造。
- **改期 vs 复刻 / 周期重置**：
  - 同一活动延期 / 调整结束时间：**沿用原 `id`**（客户端保留打卡状态，并在 Phase 3 自动撤旧排新提醒）。
  - 活动复刻或周期玩法下一期重置：**更换新 `id`**（确保上期打卡状态不会污染下期）。
- **客户端手动事件隔离**：客户端手动录入的事件统一使用 `manual:` 前缀（分表存储），绝不与数据引擎 `id` 碰撞。

### 4.2 时间边界与跨时区规范（`[startTime, endTime)`）
- **统一输出格式**：带明确 `+08:00` 偏移量的 ISO 8601 字符串（例如 `2026-12-26T18:00:00+08:00`），基准一律为国服 / UTC+8 北京时间。
- **半开区间语义**：所有事件区间统一按 **`[startTime, endTime)`** 解释：
  - `now < startTime`：即将开始（upcoming）
  - `startTime <= now < endTime`：进行中（active）
  - `now >= endTime`：已结束 / 截止瞬间即过期（expired）
- **跨时区一致性**：程序内部统一使用 UTC 绝对时间戳比较与计算剩余时间，界面分日分组与甘特图标尺强制锁定 `Asia/Shanghai (UTC+8)`，确保设备切至任意时区（如美西）均严格对齐北京时间。
- **周期玩法（`endgame`）**：输出本期实际可挑战区间，结算空档单独留空；避免输出 `startTime === endTime` 的零时长节点事件。

### 4.3 `1.0.0` 特殊场景事件语义共识
1. **活动与延期兑换商店（FGO / 碧蓝航线等）**：
   - 同一活动拆分为独立的 `event` 与 `shop` 条目，各自填写**真实开放时间与真实截止时间**（商店若自活动首日即开放，不得把活动结束日当作商店 `startTime`）。
   - 客户端视两者完全独立：对 `event` 打卡或 `event` 过期，**绝不**隐藏关联 `shop`，亦**不**取消 `shop` 提醒。
2. **前瞻直播与短时效兑换码（`livestream`）**：
   - `endTime` 仅表示直播结束时刻；`redeemCodes` 仅允许出现在 `category === 'livestream'` 事件中。
   - 已知兑换码截止时间时在 `notes` 中明示并附公告 `sourceUrl`；客户端在直播结束后仍保留专门的兑换码查阅与一键复制入口，**禁止**把直播结束视为码失效，**禁止**从 `notes` 文本反推倒计时。
3. **版本更新与例行维护（`maintenance`）**：
   - 有官方预计结束时间时，在 `notes` 中显式标明「预计」；客户端维护类提醒默认对齐 **`startTime`**（开服/停机开始前提醒）。
   - 结束时间完全未知时，数据引擎暂缓入库并记入待复查公告待下次抓取补齐，**禁止**填充零时长、午夜或远期占位值。

### 4.4 双端运行时校验与版本兼容共识
- **版本规则**：载荷版本以 `schemaVersion` 为准（与共享包 `package.json` 版本 `0.1.0` 分离）。遵循语义版本：补丁号修正文档/兼容缺陷、次版本仅新增可忽略可选字段、主版本变更代表破坏性改动。
- **双端均须执行的运行时校验项**：
  1. `schemaVersion` 为有效 SemVer 且主版本为 `1`（客户端向前兼容：自动忽略 `1.x` 中未知扩展字段，拒绝不兼容主版本如 `2.x`）。
  2. `generatedAt`、`startTime`、`endTime` 为有效 ISO 8601 字符串且必须携带显式时区偏移（拒绝无时区裸时间）。
  3. `gameId` 属于 8 款合法枚举、`category` 属于 6 类合法枚举。
  4. `id`、`title` 为非空字符串，同批 `events` 内 `id` 全局唯一。
  5. 起止时间满足 `startTime < endTime`（严格杜绝倒挂与零时长占位）。
  6. `redeemCodes` 仅在 `category === 'livestream'` 时允许存在且元素均为非空字符串。
  7. 远端载荷不填充 `isCompleted`、`isManual`；客户端解析时显式剥离远端误带字段，仅使用本地状态表。
- **整包刷新与单游容错**：
  - 数据引擎单游采集失败时，建议保留该游戏仍有效的上次结果，异常全空时暂停覆盖 `events.json`。
  - 客户端采用先读本地 IndexedDB 快照 + 后台限时拉取；遇到 HTML 错误页、损坏 JSON、不兼容主版本或更旧的 `generatedAt` 时**拒绝覆盖**，保留旧快照、手动事件与打卡记录。
  - `bannerUrl` 遇防盗链/超时/离线时客户端静默回退本地图标与游戏主题色，不影响渲染与排程。

### 4.5 覆盖游戏清单（`GameId`）与事件分类（`EventCategory`）

| `GameId` | 游戏名称（国服 / UTC+8） | 分组 |
| --- | --- | --- |
| `genshin` | 《原神》 | 米哈游全系 |
| `hsr` | 《崩坏：星穹铁道》 | 米哈游全系 |
| `zzz` | 《绝区零》 | 米哈游全系 |
| `hi3` | 《崩坏3》 | 米哈游全系 |
| `tot` | 《未定事件簿》 | 米哈游全系 |
| `ggz` | 《崩坏学园2》 | 米哈游全系 |
| `fgo_cn` | 《命运-冠位指定》（FGO 国服） | B站国服 |
| `azurlane_cn` | 《碧蓝航线》国服 | B站国服 |

| `EventCategory` | 含义与适用场景 |
| --- | --- |
| `gacha` | 卡池 / 祈愿 / 跃迁 / 调频 / 建造 UP |
| `event` | 大型 / 限时活动 |
| `shop` | 活动商店延期兑换截止（重点适配 FGO / 碧蓝航线） |
| `endgame` | 深渊 / 忘却之庭 / 虚构 / 末日 / 式舆 / 危局 / 超弦等周期重置 |
| `maintenance` | 版本更新与例行维护 |
| `livestream` | 前瞻直播与短时效兑换码 |

---

## 5. 架构、提醒预留与构建拍板记录

- **打包方案**：**Capacitor (Android APK) + Web/PWA**（桌面端按需后期再套 Tauri 壳）；前端栈为 `React + TypeScript + Tailwind CSS + Vite + Lucide Icons`，原生 `npm workspaces`，开发服务固定端口 `5173`。
- **Phase 3 安卓提醒设计对齐 `docs/REVIEW.md`**：
  - 分离检测 `POST_NOTIFICATIONS`、应用通知渠道与 `SCHEDULE_EXACT_ALARM`；无精确闹钟权限或抛出 `SecurityException` 时降级非精确提醒并明示延迟风险。
  - 逻辑键持久化映射到无冲突 32 位整数通知 ID，同步按差异撤旧排新；冷启动、回前台、改时/改时区复查对账；界面明确区分「已排程」与「已送达」。
  - `docs/REVIEW.md` 第四节 5 条联调验收样例已纳入 Phase 2/3 验收标准。
- **Phase 4 Android APK 构建策略**：优先采用 **GitHub Actions 云端打包**；若需本机本地构建，通过 Windows `subst` 虚拟英文盘符执行。

---

## 6. 契约变更日志（Changelog）

| 日期（UTC+8） | 版本 | 变更内容 | 审批状态 |
| --- | --- | --- | --- |
| 2026-12-26 | `1.0.0` | 初始落盘 `packages/shared/src/types.ts`（8 款游戏 `GameId`、6 类 `EventCategory`、`GameEvent`、`EventsPayload`） | 项目负责人已确认 |
| 2026-12-26 | `1.0.0`（语义补充） | 吸收 `docs/REVIEW.md`，在不改动 `types.ts` 前提下明确 ID 规范、`[startTime, endTime)` 边界、运行期校验与容错共识；确认方案 A 启动 Phase 2 | 项目负责人已确认 |

---

## 7. 双线并行开发指引

- **数据引擎负责人**：可立即在 `packages/data-engine/` 内按上述 `1.0.0` 契约与第 4 节规范开展抓取引擎开发，并将产物输出至 **`packages/data-engine/output/events.json`**（请勿执行 Git 提交）。
- **主程（客户端）**：同步启动 Phase 2 `apps/client` 搭建；在 `events.json` 产出前提供仅限开发模式的调试样例开关用于界面与联调样例验证，文件落盘后可零改动直接切换消费真实数据。
