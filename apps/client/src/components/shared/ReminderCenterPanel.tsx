import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarPlus,
  CheckCircle2,
  Copy,
  FlaskConical,
  LayoutGrid,
  Monitor,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  Webhook,
} from 'lucide-react';
import { copyTextToClipboard } from '@/platform/clipboard';
import { generateIcsCalendar } from '@/platform/icsExport';
import {
  notificationEngine,
  type PermissionValue,
} from '@/platform/notifications';
import { WIDGET_PREFS_KEY } from '@/platform/widgetBridge';
import { NOTIFICATION_CHANNELS } from '@/services/notificationEngine';
import { formatBeijingFull } from '@/services/time';
import {
  buildWebhookPayload,
  sendWebhookTest,
  WEBHOOK_PRESETS,
  type WebhookPreset,
  type WebhookTestResult,
} from '@/services/webhook';
import { useAppStore } from '@/stores/useAppStore';

export type ReminderTab = 'alarms' | 'ics' | 'webhook' | 'widget';

function permBadge(val: PermissionValue): { label: string; cls: string } {
  switch (val) {
    case 'granted':
      return { label: '已授权', cls: 'bg-emerald-500/15 text-emerald-500' };
    case 'denied':
      return { label: '已拒绝', cls: 'bg-rose-500/15 text-rose-500' };
    case 'prompt':
      return { label: '未申请', cls: 'bg-amber-500/15 text-amber-500' };
    default:
      return { label: '非原生环境', cls: 'bg-subtle text-ink-muted' };
  }
}

export const ReminderCenterPanel: React.FC<{ initialTab?: ReminderTab }> = ({
  initialTab = 'alarms',
}) => {
  const {
    preferences,
    subscribedEvents,
    urgentEvents,
    permissionState,
    reconcileSummary,
    widgetSnapshot,
    setExactAlarmEnabled,
    requestNotificationPermission,
    openExactAlarmSettings,
    sendTestNotification,
    reconcileRemindersNow,
    refreshWidgetSnapshotNow,
    setDevPermissionSimulation,
    exportBatchIcs,
    updateWebhookConfig,
    showToast,
  } = useAppStore();

  const [tab, setTab] = useState<ReminderTab>(initialTab);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookResult, setWebhookResult] = useState<WebhookTestResult | null>(null);
  const [showWidgetRaw, setShowWidgetRaw] = useState(false);

  const exportableAllEvents = useMemo(
    () =>
      subscribedEvents
        .filter((i) => !i.isCompleted && i.timing.phase !== 'expired')
        .map((i) => i.event),
    [subscribedEvents],
  );

  const icsPreviewSnippet = useMemo(() => {
    const sample = exportableAllEvents.slice(0, 1);
    if (sample.length === 0) return '暂无未完成活动可生成预览';
    return generateIcsCalendar(sample, preferences.reminders)
      .split('\r\n')
      .slice(0, 26)
      .join('\n');
  }, [exportableAllEvents, preferences.reminders]);

  const webhookPreview = useMemo(() => {
    const { bodyObj } = buildWebhookPayload(
      preferences.webhook,
      urgentEvents.map((i) => i.event),
    );
    return JSON.stringify(bodyObj, null, 2);
  }, [preferences.webhook, urgentEvents]);

  const handleRunWebhookTest = async () => {
    setTestingWebhook(true);
    setWebhookResult(null);
    try {
      const res = await sendWebhookTest(
        preferences.webhook,
        urgentEvents.map((i) => i.event),
      );
      setWebhookResult(res);
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyCurl = async () => {
    if (!webhookResult?.curlCommand) return;
    const ok = await copyTextToClipboard(webhookResult.curlCommand);
    showToast(ok ? '已复制 curl 测试命令' : '复制失败', ok ? 'success' : 'error');
  };

  const currentSim = notificationEngine.getDevSimulation();

  const tabs: Array<{ id: ReminderTab; label: string; icon: React.ReactNode }> = [
    { id: 'alarms', label: '闹钟与权限', icon: <BellRing className="h-3.5 w-3.5" /> },
    { id: 'ics', label: '.ics 日历兜底', icon: <CalendarPlus className="h-3.5 w-3.5" /> },
    { id: 'webhook', label: 'Webhook 测试', icon: <Webhook className="h-3.5 w-3.5" /> },
    { id: 'widget', label: '桌面微件层', icon: <LayoutGrid className="h-3.5 w-3.5" /> },
  ];

  const isDesktopTauri = permissionState?.platform === 'tauri-desktop';
  const notifBadge = permBadge(permissionState?.postNotifications ?? 'unsupported');
  const exactBadge = permBadge(permissionState?.exactAlarm ?? 'unsupported');

  return (
    <div className="space-y-4">
      {/* Sub-tab navigation */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-line bg-subtle p-1 sm:grid-cols-4">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-surface text-brand shadow-sm'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Local Notifications, Permissions & Diff Ledger */}
      {tab === 'alarms' && (
        <div className="space-y-4">
          {/* Risk banners (degraded exact alarm / disabled channel) */}
          {reconcileSummary?.channelWarning && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-500">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="leading-relaxed">
                <div className="font-semibold">通知渠道或总开关已关闭</div>
                <p className="mt-0.5 opacity-90">{reconcileSummary.channelWarning}</p>
              </div>
            </div>
          )}

          {reconcileSummary?.degradedToInexact && reconcileSummary.degradeReason && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="leading-relaxed">
                <div className="font-semibold">已自动降级为非精确提醒（存在延迟风险）</div>
                <p className="mt-0.5 opacity-90">{reconcileSummary.degradeReason}</p>
              </div>
            </div>
          )}

          {/* Split Permission Status Cards */}
          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {isDesktopTauri ? 'Windows 桌面通知与托盘体检' : '安卓权限与通道体检'}
                  {permissionState?.isSimulated && (
                    <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-500">
                      DEV 模拟态
                    </span>
                  )}
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {isDesktopTauri
                    ? '通过 Windows 原生 Toast 通知与系统托盘常驻轮询守护临期活动，打卡取消与幂等去重自动生效'
                    : '分离检查 POST_NOTIFICATIONS、通知渠道开关与 Android 12+ SCHEDULE_EXACT_ALARM'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void reconcileRemindersNow(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink hover:border-brand"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>立即对账排程</span>
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-subtle/50 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-ink">
                    {isDesktopTauri ? 'Windows 原生通知权限' : '系统通知权限（Android 13+）'}
                  </span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${notifBadge.cls}`}>
                    {notifBadge.label}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-ink-muted">
                  拒绝时保留站内待办与紧急提醒栏，不会阻断正常使用。
                </p>
                <button
                  type="button"
                  onClick={() => void requestNotificationPermission()}
                  className="mt-2.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand"
                >
                  申请 / 复查通知权限
                </button>
              </div>

              {isDesktopTauri ? (
                <div className="rounded-xl border border-line bg-subtle/50 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">系统托盘常驻守护</span>
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-500">
                      常驻轮询中
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
                    关闭窗口（×）后程序自动最小化到托盘，定时核对已排程的临期提醒并弹出 Windows 原生通知，已打卡或已送达自动去重。
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-line bg-subtle/50 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">精确闹钟（SCHEDULE_EXACT_ALARM）</span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${exactBadge.cls}`}>
                      {exactBadge.label}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span>启用准点精确闹钟（仅关键节点使用）</span>
                    <input
                      type="checkbox"
                      checked={preferences.exactAlarmEnabled}
                      onChange={(e) => void setExactAlarmEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent-brand)]"
                    />
                  </div>
                  {preferences.exactAlarmEnabled && (
                    <button
                      type="button"
                      onClick={() => void openExactAlarmSettings()}
                      className="mt-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand"
                    >
                      去系统开启精确闹钟
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 3 Notification Channels (Android / Web preview) */}
            {!isDesktopTauri && (
            <div className="mt-3 rounded-xl border border-line bg-subtle/40 p-3">
              <div className="mb-2 text-xs font-semibold text-ink">
                Android Notification Channels（3 级隔离通道）
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {NOTIFICATION_CHANNELS.map((ch) => {
                  const state = permissionState?.channels.find((c) => c.id === ch.id);
                  const enabled = state ? state.enabled : true;
                  return (
                    <div
                      key={ch.id}
                      className="rounded-lg border border-line bg-surface px-2.5 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-ink">{ch.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            enabled
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {enabled ? '开启' : '已关闭'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                        {ch.id} · P{ch.importance}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void sendTestNotification()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>发送测试通知</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('ics')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3.5 py-2 text-xs font-medium text-ink hover:border-brand"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-brand" />
                <span>导出 .ics 防杀后台兜底</span>
              </button>
            </div>
          </section>

          {/* DEV-only REVIEW.md §4 Case 5 simulator */}
          {import.meta.env.DEV && (
            <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FlaskConical className="h-3.5 w-3.5 text-amber-500" />
                <span>开发期权限降级演练（对应 REVIEW.md 验收样例 5，生产自动剔除）</span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void setDevPermissionSimulation({
                      active: true,
                      postNotifications: 'granted',
                      exactAlarm: 'denied',
                      channelDisabled: false,
                    })
                  }
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
                >
                  ① 允许通知 + 拒绝精确闹钟
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void setDevPermissionSimulation({
                      active: true,
                      postNotifications: 'granted',
                      exactAlarm: 'denied',
                      channelDisabled: true,
                    })
                  }
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
                >
                  ② 关闭通知渠道
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void setDevPermissionSimulation({
                      active: true,
                      postNotifications: 'granted',
                      exactAlarm: 'granted',
                      channelDisabled: false,
                    })
                  }
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
                >
                  ③ 恢复全部授权并重新对账
                </button>
                {currentSim?.active && (
                  <button
                    type="button"
                    onClick={() => void setDevPermissionSimulation(null)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-500"
                  >
                    退出模拟态
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Reconciled Schedule Ledger (Honest: Scheduled vs Delivered) */}
          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  排程对账队列（稳定 32 位通知 ID）
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  已排程 {reconcileSummary?.scheduledCount ?? 0} 条 · 已送达{' '}
                  {reconcileSummary?.deliveredCount ?? 0} 条（界面严格区分「已排程」与「已送达」）
                </p>
              </div>
              {reconcileSummary && (
                <span className="rounded-lg bg-subtle px-2 py-1 font-mono text-[11px] text-ink-muted">
                  最近对账：+{reconcileSummary.added} / -{reconcileSummary.canceled} / =
                  {reconcileSummary.unchanged}
                </span>
              )}
            </div>

            {!reconcileSummary || reconcileSummary.ledger.length === 0 ? (
              <div className="mt-3 rounded-xl bg-subtle/60 p-5 text-center text-xs text-ink-muted">
                当前订阅的未完成活动中暂无未来待触发的提醒节点。
              </div>
            ) : (
              <div className="mt-3 max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {reconcileSummary.ledger.map((item) => (
                  <div
                    key={item.logicalKey}
                    className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.status === 'delivered'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-brand-soft text-brand'
                          }`}
                        >
                          {item.status === 'delivered' ? '已送达' : '已排程'}
                        </span>
                        <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                          #{item.notificationId}
                        </span>
                        <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-secondary">
                          {isDesktopTauri ? '桌面托盘提醒' : item.exactUsed ? '精确闹钟' : '非精确'}
                        </span>
                      </div>
                      <div className="mt-1 truncate font-semibold text-ink">
                        {item.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                        {item.body}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px] text-ink-secondary">
                      <div>{formatBeijingFull(item.triggerAtMs)}</div>
                      <div className="text-[10px] text-ink-muted">{item.channelId}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Platform Reliability Guidance */}
          {isDesktopTauri ? (
            <section className="rounded-2xl border border-line bg-surface p-4 text-xs text-ink-secondary">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <Monitor className="h-4 w-4 text-brand" />
                <span>Windows 桌面端常驻提醒与可靠性说明</span>
              </div>
              <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed">
                <li>
                  <strong>最小化到系统托盘</strong>：点击窗口关闭按钮（×）不会退出进程，程序会驻留任务栏托盘持续守护临期活动，并每 30 分钟静默刷新一次远端数据。
                </li>
                <li>
                  <strong>开机静默自启</strong>：可在「通用设置与备份 → Windows 桌面与系统托盘」开启开机静默启动到托盘；若开启了 Windows 专注助手（勿扰模式），通知将暂存至右下角通知中心。
                </li>
                <li>
                  <strong>跨设备防漏兜底</strong>：离开电脑时建议配合安卓客户端、Webhook 推送或导出 <code>.ics</code> 写入系统日历。
                </li>
              </ul>
            </section>
          ) : (
            <section className="rounded-2xl border border-line bg-surface p-4 text-xs text-ink-secondary">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <Smartphone className="h-4 w-4 text-brand" />
                <span>国产安卓 ROM 防杀后台与可靠性说明</span>
              </div>
              <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed">
                <li>
                  <strong>小米 HyperOS / 华为 HarmonyOS / OPPO ColorOS / vivo OriginOS</strong>：请在系统设置中为本应用开启「允许自启动」并将省电策略设为「无限制」，避免锁屏后延迟闹钟。
                </li>
                <li>
                  <strong>Android 15 强行停止与重启说明</strong>：手动「强行停止」或设备重启会清空系统 PendingIntent；冷启动或回到前台时本引擎会自动重新对账恢复，<strong>不承诺强停后一定准时触发</strong>。
                </li>
                <li>
                  <strong>终极防漏兜底</strong>：对绝不能错过的卡池/商店截止，请一键导出 <code>.ics</code> 交由手机自带系统日历接管提醒。
                </li>
              </ul>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: .ics Calendar Fallback */}
      {tab === 'ics' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-ink">
                标准 .ics 系统日历强提醒（防杀后台兜底）
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              生成符合 RFC 5545 规范、内嵌 <code className="font-mono">VTIMEZONE (Asia/Shanghai)</code> 与{' '}
              <code className="font-mono">VALARM</code> 的标准日历文件。导入手机自带日历后，即使本应用被系统强停、清理后台，手机日历仍会准时弹窗响铃。
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => exportBatchIcs('all')}
                className="flex flex-col items-start gap-1 rounded-xl bg-brand p-3.5 text-left text-white transition-opacity hover:opacity-90"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <CalendarPlus className="h-4 w-4" />
                  导出全部未完成活动（{exportableAllEvents.length} 项）
                </span>
                <span className="text-[11px] opacity-85">
                  含活动/卡池/独立商店截止前提醒 + 最后 2 小时二次兜底
                </span>
              </button>

              <button
                type="button"
                onClick={() => exportBatchIcs('urgent')}
                className="flex flex-col items-start gap-1 rounded-xl border border-line bg-subtle p-3.5 text-left text-ink transition-colors hover:border-brand"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  仅导出 3 天内紧迫活动（{urgentEvents.length} 项）
                </span>
                <span className="text-[11px] text-ink-muted">
                  轻量导入，只把最紧要的 DDL 写入系统日历
                </span>
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-line bg-subtle/50 p-3">
              <div className="mb-1.5 text-[11px] font-semibold text-ink-secondary">
                RFC 5545 生成片段预览（UTC+8 + VALARM）
              </div>
              <pre className="max-h-52 overflow-auto font-mono text-[11px] leading-relaxed text-ink-secondary">
                {icsPreviewSnippet}
              </pre>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Webhook Push Config & Test */}
      {tab === 'webhook' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">Webhook 外部推送配置与测试</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  支持飞书、钉钉、企业微信、Server酱、Bark 及自定义 JSON 接口
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={preferences.webhook.enabled}
                  onChange={(e) => void updateWebhookConfig({ enabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-brand)]"
                />
              </label>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {WEBHOOK_PRESETS.map((p) => {
                const active = preferences.webhook.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void updateWebhookConfig({ preset: p.id as WebhookPreset })}
                    className={`rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'border-brand bg-brand-soft text-brand'
                        : 'border-line bg-subtle/50 text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 space-y-3 text-xs">
              <label className="block">
                <span className="mb-1 block font-medium text-ink-secondary">Webhook URL</span>
                <input
                  type="url"
                  value={preferences.webhook.endpoint}
                  onChange={(e) => void updateWebhookConfig({ endpoint: e.target.value })}
                  placeholder={
                    WEBHOOK_PRESETS.find((p) => p.id === preferences.webhook.preset)?.placeholder
                  }
                  className="w-full rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
                />
              </label>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block font-medium text-ink-secondary">
                    消息标签 / 机器人关键词
                  </span>
                  <input
                    type="text"
                    value={preferences.webhook.customTag}
                    onChange={(e) => void updateWebhookConfig({ customTag: e.target.value })}
                    placeholder="巡星历"
                    className="w-full rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-ink outline-none focus:border-brand"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block font-medium text-ink-secondary">
                    Authorization 请求头（可选）
                  </span>
                  <input
                    type="password"
                    value={preferences.webhook.authHeader}
                    onChange={(e) => void updateWebhookConfig({ authHeader: e.target.value })}
                    placeholder="Bearer xxxxx（仅本地保存）"
                    className="w-full rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
                  />
                </label>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testingWebhook}
                onClick={() => void handleRunWebhookTest()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{testingWebhook ? '正在发送测试...' : '发送测试推送'}</span>
              </button>
            </div>

            {webhookResult && (
              <div
                className={`mt-3 rounded-xl border p-3 text-xs ${
                  webhookResult.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {webhookResult.ok ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  <span>{webhookResult.message}</span>
                </div>
                {webhookResult.responsePreview && (
                  <pre className="mt-2 max-h-24 overflow-auto rounded-lg bg-black/20 p-2 font-mono text-[11px] text-ink">
                    {webhookResult.responsePreview}
                  </pre>
                )}
                {webhookResult.corsSuspected && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCurl()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand"
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    <span>复制等价 curl 命令在终端测试</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-line bg-subtle/50 p-3">
              <div className="mb-1.5 text-[11px] font-semibold text-ink-secondary">
                请求体 JSON 预览（实时取当前临期活动）
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-ink-secondary">
                {webhookPreview}
              </pre>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Android Widget Shared Data Layer */}
      {tab === 'widget' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  安卓桌面微件数据共享层（SharedPreferences 桥接）
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  自动写入 <code className="font-mono">@capacitor/preferences</code>（底层对应 Android{' '}
                  <code className="font-mono">CapacitorStorage / {WIDGET_PREFS_KEY}</code>），Phase 4 原生{' '}
                  <code className="font-mono">AppWidgetProvider</code> 可零 WebView 启动直接读取
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshWidgetSnapshotNow(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink hover:border-brand"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>刷新快照</span>
              </button>
            </div>

            {/* Simulated Android 4x2 Home Widget Preview */}
            <div className="mt-4 rounded-2xl border border-line-strong bg-elevated p-4 shadow-card">
              <div className="flex items-center justify-between border-b border-line pb-2">
                <div className="flex items-center gap-2">
                  <img src="./icon.svg" alt="" className="h-5 w-5 rounded" />
                  <span className="text-xs font-bold text-ink">巡星历 · 桌面微件预览（4×2）</span>
                </div>
                <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-500">
                  {widgetSnapshot?.urgentCount ?? 0} 项临期
                </span>
              </div>

              <div className="mt-2.5 space-y-1.5">
                {widgetSnapshot && widgetSnapshot.topEvents.length > 0 ? (
                  widgetSnapshot.topEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate text-ink">
                        <span className="mr-1.5 font-semibold text-brand">[{ev.gameName}]</span>
                        {ev.title}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-semibold ${
                          ev.urgency === 'critical'
                            ? 'text-rose-500'
                            : ev.urgency === 'soon'
                              ? 'text-amber-500'
                              : 'text-ink-muted'
                        }`}
                      >
                        {ev.countdownLabel}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="py-4 text-center text-xs text-ink-muted">
                    暂无进行中的优先活动
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-line pt-2 font-mono text-[10px] text-ink-muted">
                <span>
                  共享键：{WIDGET_PREFS_KEY}
                </span>
                <span>更新于 {widgetSnapshot?.updatedAt.slice(5, 16) ?? '--'}</span>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowWidgetRaw((v) => !v)}
                className="text-xs font-medium text-brand hover:underline"
              >
                {showWidgetRaw ? '收起共享层原始 JSON' : '查看共享层原始 JSON 协议'}
              </button>
              {widgetSnapshot && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(
                      JSON.stringify(widgetSnapshot, null, 2),
                    );
                    showToast(ok ? '已复制微件 JSON 快照' : '复制失败', ok ? 'success' : 'error');
                  }}
                  className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink"
                >
                  <Copy className="h-3 w-3" />
                  <span>复制 JSON</span>
                </button>
              )}
            </div>

            {showWidgetRaw && widgetSnapshot && (
              <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-line bg-subtle/60 p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                {JSON.stringify(widgetSnapshot, null, 2)}
              </pre>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
