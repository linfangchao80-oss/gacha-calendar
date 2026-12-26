# Phase 1 架构与数据契约审查

审查依据为 `docs/COLLAB.md` 第 4～6 节、`packages/shared/src/types.ts`（契约 `1.0.0`）及共享包入口。审查时 `apps/` 为空，以下为设计审查和建议验收项，尚未进行客户端构建或真机验证。

**建议 Phase 2 按 1.0.0 启动 UI 联调。** 8 款游戏和 6 类事件已覆盖。优先固定事件身份、时间边界和缓存更新规则。自动提醒上线前，需解决兑换码单独到期、维护结束待定和 Android 权限降级。下文新字段均为提案，须经项目负责人批准，由主程更新共享类型并登记到 COLLAB 第 6 节。审批前引擎只输出当前契约。

## 一、Phase 2 先统一事件语义

| 场景与依据 | 1.0.0 可执行方案 | 后续契约建议 |
| --- | --- | --- |
| FGO、碧蓝活动结束后仍可兑换（types.ts 第 13–14 行） | 同一活动拆成独立的 `event` 和 `shop`，使用各自真实开放与截止时间。活动打卡或过期不隐藏商店，也不取消兑换提醒。商店从活动首日开放时，不能把活动结束日当作商店开始日。 | 可选 `parentEventId` 用于归组。父活动滑出时间窗口时，商店仍可独立展示。 |
| 前瞻直播结束后兑换码仍有效（第 25、28 行） | `endTime` 只表示直播结束。`redeemCodes` 仅放在 `livestream`。已知兑换期限用 `notes` 明示并附公告入口，直播结束后仍允许查阅。禁止从备注推算倒计时或把直播结束当成码失效。 | 增加可选 `redeemCodeDetails?: { code: string; expiresAt?: string }[]`，按码提醒，未知截止不排程。兼容期保留原数组并校验两者码集合一致。 |
| 维护只公布开服预估或结束待定（第 24–25 行） | 有官方预计时间时在 `notes` 标明“预计”，维护类默认只提醒开始。完全未知时暂缓入库并记录待复查公告，下次抓取补齐。禁止填零时长、午夜或远期占位值。 | 建议下一主版本用 `endStatus` 区分 confirmed、estimated、unknown，仅 unknown 允许 `endTime: null`。待定项展示“待公告”，不按结束时刻排序、过期或发通知。 |

- **身份与改期**　建议 `<gameId>:<category>:<来源活动键或玩法期号>`。同公告多卡池再加池标识。标题、抓取时间和可改的截止时间不参与 ID。延期沿用原 ID，复刻和下期重置换 ID。上期打卡不能带到下期。
- **时间边界**　统一输出带 `+08:00` 的 ISO 8601，按时间戳比较，用 `Asia/Shanghai` 分日展示。建议区间为 `[startTime, endTime)`，在截止瞬间过期。周期玩法用本期实际可挑战区间，结算空档单独留空。避免把每个重置节点写成起止相同的事件。
- **运行时校验**　共享入口仅导出类型（index.ts 第 1–6 行）。两端都需校验版本、枚举、必填字符串、有效日期及偏移、起止顺序、唯一 ID 和兑换码分类。远端数据不写入本地 `isCompleted`、`isManual`。载荷版本取 `schemaVersion`，与共享包版本 `0.1.0` 分开。建议补丁只修正文档或兼容错误，次版本增加可忽略的可选字段，破坏兼容性时升主版本。旧端须先支持忽略新增字段，再发布次版本。

## 二、Phase 3 安卓提醒的失效与恢复

1. **分开检查权限。** Android 13+ 检查 `POST_NOTIFICATIONS`、应用通知开关及对应渠道。不可展示时提示用户并保留站内待办。Android 12+ 使用精确闹钟前另查 `canScheduleExactAlarms()` 或插件 `checkExactNotificationSetting()`。Android 14+ 上面向 API 33+ 的普通新装应用通常没有预授权。仅用户开启准点提醒时引导授权，拒绝或调度抛出 `SecurityException` 时改用非精确提醒并标明可能延迟。[通知权限](https://developer.android.com/develop/ui/compose/notifications/notification-permission) · [精确闹钟默认权限](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms)
2. **按差异重排。** 以事件 ID、提醒种类、提前量及必要的码标识组成逻辑键，持久化到不冲突的 Android 32 位整数 ID。读取待发列表，改期先撤旧再排新，已完成、已撤下或过期则取消。相同快照重复同步不增加通知。Doze 下仅关键节点启用 `allowWhileIdle`，相近提醒合并，避免触发频率限制。[Capacitor 本地通知](https://capacitorjs.com/docs/apis/local-notifications)
3. **不能依赖 WebView 常驻。** 系统重启会清除闹钟，撤销精确授权会取消未来精确闹钟。核对所选插件的接收器与持久化实现，必要时由原生层保存最小排程，处理开机和重新授权广播。冷启动、回前台、改时或切换时区后复查权限并对账，过滤已过期项。Android 15 强行停止会取消待处理的 PendingIntent，恢复使用后重建。[闹钟恢复](https://developer.android.com/develop/background-work/services/alarms) · [Android 15 停止状态](https://developer.android.com/about/versions/15/behavior-changes-all)
4. **国产 ROM 单独验收。** 在目标机型分别测锁屏省电、划掉任务、禁自启动、系统强停和重启。记录机型、系统版本、计划与实际送达时间。提供测试通知、自启动及电池限制说明和可选日历导出。界面区分“已排程”和“已送达”，不承诺强停后准时触发。桌面 PWA 关闭后也不依赖页面定时器。

## 三、双端发布与离线缓存

- **分开开发路径与发布地址。** Vite 开发期只映射 `packages/data-engine/output/events.json` 单文件。发布时使用可配置的 HTTPS 数据地址，验证 PWA 子路径、APK WebView 来源和跨域响应。先构建 Web，确认 `webDir` 指向实际产物，再执行 `cap sync android`。随包快照只作首次离线兜底，生产构建排除 Mock 与开发地址。[Vite 静态资源](https://vite.dev/guide/assets.html) · [Capacitor 同步流程](https://capacitorjs.com/docs/basics/workflow)
- **先读缓存，校验后替换。** PWA 外壳可预缓存，活动数据单独联网更新，避免被 Service Worker 长期固定。先显示最近有效快照，后台限时拉取。拒绝不支持的主版本、损坏数据和更旧的 `generatedAt`，在同一 IndexedDB 事务内比较版本并替换快照，成功后才更新提醒。断网、超时、写入失败时保留旧数据并标明时间。无可用快照时展示离线空态与重试。
- **区分整包时间与单游新鲜度。** `generatedAt` 仅代表组包时间，单游采集失败时旧数据可能被重新打包。建议引擎保留该游戏仍有效的上次结果，异常全空时暂停覆盖。后续可增加按游戏记录的最近成功时间与采集状态。客户端按当前时间过滤过期项，恢复联网或回前台时刷新，避免短效码一直显示可用。
- **保护用户数据。** 远端快照、手动事件、打卡与提醒偏好分表存储，按稳定 ID 合并。手动项使用独立 ID 前缀。浏览器存储可能被清理，重要本地数据提供导出恢复。图片设容量上限，`bannerUrl` 遇到防盗链、超时或离线时回退本地图标，图片失败不影响列表与排程。[浏览器存储回收](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

## 四、联调验收样例（待执行）

| 操作 | 预期结果 |
| --- | --- |
| 北京时间 14:00 活动结束，次日 12:00 商店关闭，设备切换到美西时区 | 活动到点过期，商店仍显示剩余 22 小时，提醒对应同一绝对时刻。 |
| 直播 21:00 结束，码次日 12:00 到期，另有一条结束待定的维护 | 当前版本可查期限说明，无错误的 21:00 失效提醒，无伪造维护截止时间。 |
| 同一活动同步两次、再延期一天，随后断网重启 | 打卡状态保留，未完成项只剩新时间的一份提醒，旧时刻不触发。 |
| 已有有效快照后，依次返回 HTML 错误页、旧快照和不兼容主版本 | 均不覆盖有效数据，不清空手动事件，不误撤提醒。 |
| APK 首装拒绝精确闹钟、允许通知，随后关闭通知渠道 | 先显示延迟风险，后显示渠道关闭。恢复授权后重新对账，无重复排程。 |
