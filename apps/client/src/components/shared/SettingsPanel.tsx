import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Cloud,
  Database,
  Download,
  FlaskConical,
  Link2,
  Monitor,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Upload,
} from 'lucide-react';
import { CATEGORIES_REGISTRY } from '@/config/categories';
import {
  getAutostartEnabled,
  isTauriDesktop,
  setAutostartEnabled,
} from '@/platform/tauriRuntime';
import {
  BUILD_TIME_EVENTS_URL,
  REMOTE_DATA_TEMPLATES,
  resolveDataSource,
} from '@/services/dataSync';
import { formatBeijingFull, parseIsoMs } from '@/services/time';
import type { ThemeMode } from '@/storage/db';
import { WebDavSyncProviderStub } from '@/storage/syncProvider';
import { useAppStore } from '@/stores/useAppStore';

const LEAD_PRESETS = [
  { label: '1 小时前', minutes: 60 },
  { label: '6 小时前', minutes: 360 },
  { label: '24 小时前', minutes: 1440 },
  { label: '3 天前', minutes: 4320 },
];

export const SettingsPanel: React.FC = () => {
  const {
    preferences,
    snapshot,
    syncStatus,
    setTheme,
    setRemoteDataUrl,
    refreshData,
    updateReminderPref,
    updateWebDavConfig,
    toggleDevSampleMode,
    runDevFaultTest,
    exportBackup,
    importBackup,
    showToast,
  } = useAppStore();

  const isDesktop = isTauriDesktop();
  const [urlDraft, setUrlDraft] = useState(preferences.remoteDataUrl);
  const [repoSlug, setRepoSlug] = useState('');
  const [webdavStatus, setWebdavStatus] = useState<string>('');
  const [autostartEnabled, setAutostartState] = useState(false);
  const [autostartLoaded, setAutostartLoaded] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUrlDraft(preferences.remoteDataUrl);
  }, [preferences.remoteDataUrl]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void getAutostartEnabled().then((enabled) => {
      if (!active) return;
      setAutostartState(enabled);
      setAutostartLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [isDesktop]);

  const handleToggleAutostart = async (next: boolean) => {
    if (!isDesktop || autostartBusy) return;
    setAutostartBusy(true);
    try {
      const res = await setAutostartEnabled(next);
      setAutostartState(res.enabled);
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setAutostartBusy(false);
    }
  };

  const resolvedSource = resolveDataSource(preferences.remoteDataUrl);

  const handleSaveAndSyncUrl = async () => {
    const trimmed = urlDraft.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      showToast('请输入以 https:// 或 http:// 开头的完整 URL（留空恢复默认）', 'warning');
      return;
    }
    await setRemoteDataUrl(trimmed);
    await refreshData(false);
  };

  const handleApplyTemplate = (buildUrl: (owner: string, repo: string) => string) => {
    const parts = repoSlug
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);
    const owner = parts[0] || '<owner>';
    const repo = parts[1] || '<repo>';
    setUrlDraft(buildUrl(owner, repo));
    if (parts.length < 2) {
      showToast('已填入模板链接，请替换 <owner>/<repo> 后保存同步', 'info');
    } else {
      showToast('已按仓库名生成远端地址，点击「保存并同步」生效', 'info');
    }
  };

  const handleExport = async () => {
    const json = await exportBackup();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gacha-calendar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出本地 JSON 备份', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await importBackup(text);
    e.target.value = '';
  };

  const handleTestWebDav = async () => {
    const stub = new WebDavSyncProviderStub();
    const res = await stub.testConnection(preferences.webdav);
    setWebdavStatus(res.message);
    showToast(res.message, res.ok ? 'success' : 'info');
  };

  const themeOptions: Array<{
    id: ThemeMode;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    { id: 'light', label: '浅色', desc: '清爽高对比', icon: <Sun className="h-4 w-4" /> },
    { id: 'dark', label: '深色', desc: '低眩光石墨', icon: <Moon className="h-4 w-4" /> },
    {
      id: 'oled',
      label: 'OLED 纯黑',
      desc: '#000000 省电',
      icon: <Smartphone className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Theme selection */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <h3 className="text-sm font-semibold text-ink">外观主题</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          完整适配浅色、深色与 OLED 纯黑屏幕，自动同步系统状态栏配色
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2.5">
          {themeOptions.map((opt) => {
            const active = preferences.theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void setTheme(opt.id)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? 'border-brand bg-brand-soft text-ink'
                    : 'border-line bg-subtle/50 text-ink-secondary hover:bg-subtle'
                }`}
              >
                <span className={active ? 'text-brand' : 'text-ink-muted'}>
                  {opt.icon}
                </span>
                <span className="text-xs font-semibold text-ink">{opt.label}</span>
                <span className="text-[11px] text-ink-muted">{opt.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 1.5 Desktop-only Windows tray & silent autostart (hidden on Web & Android) */}
      {isDesktop && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-brand" />
            <h3 className="text-sm font-semibold text-ink">Windows 桌面与系统托盘</h3>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            点击窗口关闭按钮（×）会最小化到 Windows 系统托盘继续常驻守护提醒；右键托盘图标可「打开主界面 / 立即同步数据 / 退出」
          </p>

          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-subtle/50 p-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink">开机静默启动到托盘</div>
              <div className="mt-0.5 text-[11px] text-ink-muted">
                随 Windows 开机自动启动并隐藏至系统托盘（不弹出主窗口），持续守护临期活动与前瞻兑换码提醒
              </div>
            </div>
            <label className="relative inline-flex shrink-0 cursor-pointer items-center">
              <input
                type="checkbox"
                checked={autostartEnabled}
                disabled={!autostartLoaded || autostartBusy}
                onChange={(e) => void handleToggleAutostart(e.target.checked)}
                className="peer sr-only"
                aria-label="开机静默启动到托盘"
              />
              <span className="h-6 w-11 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-disabled:opacity-50" />
              <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
            </label>
          </div>
        </section>
      )}

      {/* 2. Production Remote Data Source & Offline Snapshot */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-brand" />
            <h3 className="text-sm font-semibold text-ink">数据源与离线快照</h3>
          </div>
          <button
            type="button"
            onClick={() => void refreshData(false)}
            disabled={syncStatus.state === 'loading'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                syncStatus.state === 'loading' ? 'animate-spin' : ''
              }`}
            />
            <span>立即同步</span>
          </button>
        </div>

        <div className="mt-3 space-y-1.5 rounded-xl bg-subtle/70 p-3 text-xs">
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-ink-muted">同步状态</span>
            <span className="text-right font-medium text-ink">{syncStatus.message}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-ink-muted">最近有效快照</span>
            <span className="font-mono text-ink">
              {snapshot
                ? `${formatBeijingFull(parseIsoMs(snapshot.payload.generatedAt))} (v${snapshot.payload.schemaVersion})`
                : '暂无本地快照'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-ink-muted">当前生效地址</span>
            <span className="truncate text-right font-mono text-[11px] text-ink-secondary">
              {resolvedSource.label}
            </span>
          </div>
          {BUILD_TIME_EVENTS_URL && (
            <div className="flex justify-between gap-2">
              <span className="shrink-0 text-ink-muted">构建预置默认源</span>
              <span className="truncate text-right font-mono text-[11px] text-ink-muted">
                {BUILD_TIME_EVENTS_URL}
              </span>
            </div>
          )}
        </div>

        {/* Custom remote events.json URL */}
        <div className="mt-3.5 space-y-2.5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-secondary">
              远端 events.json 地址（留空使用构建预置源；断网/异常时自动保留本地离线缓存）
            </span>
            <div className="flex gap-2">
              <input
                type="url"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://raw.githubusercontent.com/<owner>/<repo>/data/packages/data-engine/output/events.json"
                className="min-w-0 flex-1 rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
              />
              <button
                type="button"
                onClick={() => void handleSaveAndSyncUrl()}
                className="shrink-0 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                保存并同步
              </button>
            </div>
          </label>

          {/* GitHub data branch RAW / GitHub Pages quick template generator */}
          <div className="rounded-xl border border-line bg-subtle/40 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                <Link2 className="h-3.5 w-3.5 text-brand" />
                <span>GitHub 远端源快捷模板</span>
              </span>
              {preferences.remoteDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlDraft('');
                    void setRemoteDataUrl('');
                  }}
                  className="text-[11px] text-brand hover:underline"
                >
                  恢复默认源
                </button>
              )}
            </div>
            <input
              type="text"
              value={repoSlug}
              onChange={(e) => setRepoSlug(e.target.value)}
              placeholder="输入 GitHub 仓库（如 yourname/gacha-calendar）后点下方模板"
              className="mb-2 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
            <div className="flex flex-wrap gap-1.5">
              {REMOTE_DATA_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  title={tpl.description}
                  onClick={() => handleApplyTemplate(tpl.buildUrl)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand hover:text-ink"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Dev-only debug switch & cache-protection test */}
      {import.meta.env.DEV && (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-amber-500" />
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  开发模式调试工具（生产构建自动剔除）
                </h3>
                <p className="text-xs text-ink-muted">
                  可切换调试样例或演练缓存保护，不影响真实本地快照
                </p>
              </div>
            </div>
            <label className="relative inline-flex cursor-pointer items-center">
              <input
                type="checkbox"
                checked={preferences.devSampleMode}
                onChange={(e) => void toggleDevSampleMode(e.target.checked)}
                className="peer sr-only"
              />
              <span className="h-6 w-11 rounded-full bg-line-strong transition-colors peer-checked:bg-brand" />
              <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
            </label>
          </div>

          <div className="mt-3 border-t border-line pt-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>缓存防破坏演练（验证绝不覆盖有效快照与手动活动）：</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runDevFaultTest('htmlErrorPage')}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
              >
                模拟 HTML 错误页
              </button>
              <button
                type="button"
                onClick={() => void runDevFaultTest('olderSnapshot')}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
              >
                模拟旧 generatedAt
              </button>
              <button
                type="button"
                onClick={() => void runDevFaultTest('incompatibleMajor')}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink hover:border-brand"
              >
                模拟 v2.0.0 不兼容主版本
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 4. Reminder preferences */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-brand" />
          <h3 className="text-sm font-semibold text-ink">按事件类型提醒策略</h3>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          配置修改后自动触发本地定时闹钟差异对账，并同步生效于 .ics 日历导出
        </p>
        <div className="mt-3 divide-y divide-line">
          {CATEGORIES_REGISTRY.map((cat) => {
            const pref = preferences.reminders[cat.id];
            return (
              <div
                key={cat.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink">{cat.label}</div>
                  <div className="text-[11px] text-ink-muted">
                    {cat.reminderAnchor === 'start'
                      ? '对齐维护开始时刻提醒'
                      : cat.reminderAnchor === 'immediate'
                        ? '发现前瞻兑换码立即提醒'
                        : '对齐活动截止时刻提醒'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {cat.reminderAnchor !== 'immediate' && (
                    <select
                      value={pref.leadMinutes}
                      disabled={!pref.enabled}
                      onChange={(e) =>
                        void updateReminderPref(cat.id, {
                          leadMinutes: Number(e.target.value),
                        })
                      }
                      className="rounded-lg border border-line bg-subtle px-2 py-1 text-xs text-ink disabled:opacity-40"
                    >
                      {LEAD_PRESETS.map((p) => (
                        <option key={p.minutes} value={p.minutes}>
                          {cat.reminderAnchor === 'start' ? '开始前 ' : '截止前 '}
                          {p.label.replace('前', '')}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="checkbox"
                    checked={pref.enabled}
                    onChange={(e) =>
                      void updateReminderPref(cat.id, { enabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--accent-brand)]"
                    aria-label={`启用${cat.label}提醒`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. JSON backup & WebDAV reservation */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-brand" />
          <h3 className="text-sm font-semibold text-ink">本地备份与 WebDAV 同步预留</h3>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          导入/导出手动活动、打卡状态与订阅偏好（浏览器缓存被回收时可无损恢复）
        </p>

        <div className="mt-3 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3.5 py-2 text-xs font-medium text-ink hover:border-brand"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 JSON 备份</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3.5 py-2 text-xs font-medium text-ink hover:border-brand"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入 JSON 恢复</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>

        <div className="mt-4 space-y-2.5 border-t border-line pt-3.5">
          <div className="text-xs font-semibold text-ink-secondary">
            WebDAV 同步配置（接口已预留）
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="url"
              value={preferences.webdav.endpoint}
              onChange={(e) => void updateWebDavConfig({ endpoint: e.target.value })}
              placeholder="WebDAV 地址（如坚果云）"
              className="rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
            <input
              type="text"
              value={preferences.webdav.username}
              onChange={(e) => void updateWebDavConfig({ username: e.target.value })}
              placeholder="用户名"
              className="rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={preferences.webdav.remotePath}
              onChange={(e) => void updateWebDavConfig({ remotePath: e.target.value })}
              placeholder="远端路径 /gacha-calendar/backup.json"
              className="min-w-0 flex-1 rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink outline-none focus:border-brand"
            />
            <button
              type="button"
              onClick={() => void handleTestWebDav()}
              className="shrink-0 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-brand"
            >
              测试连接
            </button>
          </div>
          {webdavStatus && (
            <div className="text-xs text-ink-muted">{webdavStatus}</div>
          )}
        </div>
      </section>
    </div>
  );
};
