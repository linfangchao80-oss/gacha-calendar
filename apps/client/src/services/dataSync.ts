import type { EventsPayload } from '@gacha-calendar/shared';
import { saveSnapshotAtomic, type StoredSnapshot } from '@/storage/db';
import { validateEventsPayload } from './validator';

export const BUILD_TIME_EVENTS_URL = (import.meta.env.VITE_EVENTS_URL ?? '').trim();

export interface RemoteDataTemplate {
  id: 'github_data_raw' | 'github_pages' | 'github_main_raw' | 'jsdelivr_data';
  label: string;
  description: string;
  buildUrl: (owner: string, repo: string) => string;
}

export const REMOTE_DATA_TEMPLATES: readonly RemoteDataTemplate[] = [
  {
    id: 'github_data_raw',
    label: 'GitHub data 分支 RAW',
    description: '推荐：对接数据引擎定时更新的 data 分支',
    buildUrl: (owner, repo) =>
      `https://raw.githubusercontent.com/${owner}/${repo}/data/packages/data-engine/output/events.json`,
  },
  {
    id: 'github_pages',
    label: 'GitHub Pages',
    description: '适合开启 GitHub Pages 静态托管后的 HTTPS 地址',
    buildUrl: (owner, repo) => `https://${owner}.github.io/${repo}/events.json`,
  },
  {
    id: 'github_main_raw',
    label: 'GitHub main 分支 RAW',
    description: '直接读取仓库 main 分支下的 events.json',
    buildUrl: (owner, repo) =>
      `https://raw.githubusercontent.com/${owner}/${repo}/main/packages/data-engine/output/events.json`,
  },
  {
    id: 'jsdelivr_data',
    label: 'jsDelivr CDN（data 分支）',
    description: 'CDN 镜像加速访问（缓存可能延迟数分钟）',
    buildUrl: (owner, repo) =>
      `https://cdn.jsdelivr.net/gh/${owner}/${repo}@data/packages/data-engine/output/events.json`,
  },
] as const;

export type SyncOutcome =
  | {
      ok: true;
      applied: true;
      snapshot: StoredSnapshot;
      warnings: string[];
    }
  | {
      ok: true;
      applied: false;
      code: 'OLDER_SNAPSHOT';
      message: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      details?: string[];
    };

export async function ingestRawPayloadText(
  rawText: string,
  sourceLabel: string,
  options?: { allowOlder?: boolean },
): Promise<SyncOutcome> {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      code: 'HTML_RESPONSE',
      message: '远端返回了 HTML 页面而非 JSON，已保留当前有效缓存。',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      code: 'JSON_PARSE_ERROR',
      message: 'events.json 解析失败（内容损坏），已保留当前有效缓存。',
    };
  }

  const checked = validateEventsPayload(parsed);
  if (!checked.ok) {
    return {
      ok: false,
      code: checked.code,
      message: checked.message,
      details: checked.details,
    };
  }

  const saved = await saveSnapshotAtomic(checked.data, sourceLabel, options);
  if (!saved.applied) {
    return {
      ok: true,
      applied: false,
      code: 'OLDER_SNAPSHOT',
      message: `远端快照时间（${checked.data.generatedAt}）早于当前缓存（${saved.currentGeneratedAt}），已拒绝回退覆盖。`,
    };
  }

  return {
    ok: true,
    applied: true,
    snapshot: saved.snapshot,
    warnings: checked.warnings,
  };
}

export async function fetchAndIngestEvents(
  url: string,
  sourceLabel: string,
): Promise<SyncOutcome> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    const text = await response.text();
    if (!response.ok) {
      if (response.status === 404 && text.includes('EVENTS_FILE_NOT_FOUND')) {
        return {
          ok: false,
          code: 'EVENTS_FILE_NOT_FOUND',
          message:
            '本地尚未生成 packages/data-engine/output/events.json（数据引擎产出后点击刷新即可直连）。',
        };
      }
      return {
        ok: false,
        code: `HTTP_${response.status}`,
        message: `拉取失败（HTTP ${response.status}），已保留当前有效缓存。`,
      };
    }

    return ingestRawPayloadText(text, sourceLabel);
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      code: aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: aborted
        ? '拉取超时（10s），当前继续使用离线缓存。'
        : '网络连接失败或离线，当前继续使用离线缓存。',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function resolveDataSource(remoteDataUrl: string): {
  url: string | null;
  label: string;
  mode: 'custom' | 'build-default' | 'dev-local' | 'unconfigured';
} {
  const custom = remoteDataUrl.trim();
  if (custom) {
    return { url: custom, label: custom, mode: 'custom' };
  }
  if (BUILD_TIME_EVENTS_URL) {
    return {
      url: BUILD_TIME_EVENTS_URL,
      label: `${BUILD_TIME_EVENTS_URL}（构建预置）`,
      mode: 'build-default',
    };
  }
  if (import.meta.env.DEV) {
    return {
      url: '/__dev/events.json',
      label: 'packages/data-engine/output/events.json（开发直读）',
      mode: 'dev-local',
    };
  }
  return { url: null, label: '未配置远端数据源', mode: 'unconfigured' };
}

export type { EventsPayload };
