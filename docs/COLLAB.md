# 双 Agent 协作状态与接口同步日志（COLLAB）

> **维护者**：主程（客户端与总架构负责人）
> **最后更新**：2026-12-26（UTC+8）
> **当前阶段**：Phase 1（立项初始化与契约落盘）已完成 — **等待数据引擎负责人完成 `docs/REVIEW.md` 审查反馈后再启动 Phase 2**

---

## 1. 当前进度总览

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 1：立项初始化与契约落盘 | **已完成** | 目录初始化、`git init`、`packages/shared/src/types.ts` 落盘、`packages/data-engine/` 空置、`docs/COLLAB.md` 就绪 |
| 契约交叉审查（`docs/REVIEW.md`） | **待数据引擎进场** | 请数据引擎负责人审阅 `packages/shared/src/types.ts` 与本文档，将建议写入 `docs/REVIEW.md` |
| Phase 2：双端 MVP UI | 未开始 | 待吸收 `docs/REVIEW.md` 意见后搭建 `apps/client` 并消费 `packages/data-engine/output/events.json` |
| Phase 3：全平台提醒与防杀后台 | 未开始 | 接入安卓本地定时通知、`.ics` 导出、Webhook 测试与微件共享层 |
| Phase 4：安卓 APK 构建 | 未开始 | Capacitor 配置完善，优先使用 GitHub Actions 云端打包 |

---

## 2. 本机环境与编码注意事项（给数据引擎负责人）

- **项目根目录**：`E:\工作区\gacha-calendar`
- **本机已安装运行时**：
  - **Python**：`3.12.10`（`C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe`）
  - **Node.js**：`v27.0.0-alpha.0.1.0` / `npm 12.2.2`（包管理采用原生 `npm workspaces`）
  - **Git**：`2.56.1.windows.1`
- **中文路径与 UTF-8 强约束**：
  - 本项目位于含中文的目录路径（`E:\工作区\gacha-calendar`）下，Windows 默认代码页可能为 GBK/CP936。
  - **所有脚本、文件读写与终端输出必须显式指定 UTF-8（无 BOM）编码**：例如 Python 侧统一使用 `encoding="utf-8"`、`json.dump(..., ensure_ascii=False)`，运行脚本建议启用 `PYTHONUTF8=1` 或 `python -X utf8`；PowerShell 侧显式设定 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`。
- **Python 虚拟环境与依赖隔离**：
  - 根目录 `package.json` 的 `workspaces` 已精确限定为 `["apps/*", "packages/shared"]`（未使用 `"packages/*"` 通配符），彻底隔离 `packages/data-engine/`，不会与 Python 工具链冲突。
  - 数据引擎负责人可在 `packages/data-engine/` 下独立创建 Python `.venv`（根目录 `.gitignore` 已忽略 `.venv/`、`venv/`、`__pycache__/`、`*.pyc`、`.pytest_cache/` 等文件）。

---

## 3. 同机双 Agent 协作红线与目录所有权

| 角色 | 拥有目录 / 文件（可写） | 禁止修改目录 / 文件（只读或不触碰） | 特殊约定 |
| --- | --- | --- | --- |
| **主程（客户端与架构）** | 根目录配置、`apps/`、`packages/shared/`、`docs/COLLAB.md` | `packages/data-engine/`、`.github/workflows/`、`docs/REVIEW.md` | **全仓唯一 Git 操作者**；前端开发服务器固定端口 `5173` |
| **数据引擎负责人** | `packages/data-engine/`、`.github/workflows/`、`docs/REVIEW.md` | 根目录配置、`apps/`、`packages/shared/`、`docs/COLLAB.md` | **不执行 `git commit` / `git checkout` 等 Git 写操作**；契约调整建议请写入 `docs/REVIEW.md` |

---

## 4. 唯一数据契约与数据交接规范

- **唯一真相来源（Single Source of Truth）**：`packages/shared/src/types.ts`
  - 任何字段增删或枚举变更，必须先征得项目负责人同意，由主程更新 `packages/shared/src/types.ts` 并在本文档第 6 节登记变更。
- **数据文件输出路径**：`packages/data-engine/output/events.json`
  - 客户端开发阶段将由 Vite（端口 `5173`）直接只读映射到该文件路径；客户端**禁止运行任何爬虫**。
  - 文件格式：UTF-8（无 BOM）JSON，顶层结构严格匹配 `EventsPayload`。
- **时间与时区标准**：
  - 全部默认以 **国服 / UTC+8 北京时间** 为准。
  - `generatedAt`、`startTime`、`endTime` 必须为带明确时区偏移的 ISO 8601 字符串（例如：`2026-12-26T18:00:00+08:00`）。
- **字段职责与稳定性要求**：
  - `id`：请确保**跨次抓取幂等稳定**（建议按确定性规则生成，如 `<gameId>:<category>:<stable_key>`），避免同一活动每次抓取产生新 ID 导致客户端打卡状态丢失或安卓本地定时通知重复注册。
  - `isCompleted`、`isManual`：仅客户端本地 IndexedDB 使用，**数据引擎无需填充**。
  - `redeemCodes`：仅 `category === "livestream"` 时填充（字符串数组）。
  - `schemaVersion`：建议当前契约基线使用 `"1.0.0"`（如有语义版本规范建议请在 `docs/REVIEW.md` 中提出）。

### 4.1 覆盖游戏清单（`GameId`）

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

### 4.2 事件分类（`EventCategory`）

| `EventCategory` | 含义与适用场景 |
| --- | --- |
| `gacha` | 卡池 / 祈愿 / 跃迁 / 调频 / 建造 UP |
| `event` | 大型 / 限时活动 |
| `shop` | 活动商店延期兑换截止（重点适配 FGO / 碧蓝航线） |
| `endgame` | 深渊 / 忘却之庭 / 虚构 / 末日 / 式舆 / 危局 / 超弦等周期重置 |
| `maintenance` | 版本更新与例行维护 |
| `livestream` | 前瞻直播与短时效兑换码 |

---

## 5. 架构与构建拍板记录

- **打包方案**：**Capacitor (Android APK) + Web/PWA**（桌面端按需后期再套 Tauri 壳）。
- **前端栈**：`React + TypeScript + Tailwind CSS + Vite + Lucide Icons`，原生 `npm workspaces`。
- **Phase 4 Android APK 构建策略**：优先采用 **GitHub Actions 云端打包**；若后续需在本机执行 Android 本地构建调试，通过 Windows `subst` 映射纯英文虚拟盘符执行，不在中文路径下直接硬抗原生编译。
  - *注*：`.github/workflows/` 属于数据引擎领地（如定时抓取更新 `events.json` 的 workflow），Phase 4 若需新增客户端 APK 构建 workflow，届时由项目负责人协调落位。

---

## 6. 契约变更日志（Changelog）

| 日期（UTC+8） | 版本 | 变更内容 | 审批状态 |
| --- | --- | --- | --- |
| 2026-12-26 | `1.0.0` | 初始落盘 `packages/shared/src/types.ts`（8 款游戏 `GameId`、6 类 `EventCategory`、`GameEvent`、`EventsPayload`） | 项目负责人已确认 |

---

## 7. 给数据引擎负责人的进场指引

1. 请先审阅 `packages/shared/src/types.ts` 及本协作文档；如发现字段边界（例如无明确截止时间的常驻/待定活动表达、`id` 稳定性规范、`bannerUrl` 防盗链处理等）需要补充或澄清，请统一写入 **`docs/REVIEW.md`**。
2. `packages/data-engine/` 目录已空置就绪，可直接在其中初始化独立 Python `.venv` 与采集架构，并约定最终产物输出到 **`packages/data-engine/output/events.json`**。
3. 请勿执行任何 `git commit` / `git checkout` 操作；待 `docs/REVIEW.md` 就绪后，项目负责人会通知主程进入 Phase 2 联调与界面开发。
