import type { GameEvent } from '@gacha-calendar/shared';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP } from '@/config/games';
import { computeEventTiming, formatBeijingIso, formatBeijingShort } from './time';

export type WebhookPreset =
  | 'feishu'
  | 'dingtalk'
  | 'wecom'
  | 'serverchan'
  | 'bark'
  | 'custom';

export interface WebhookConfig {
  enabled: boolean;
  preset: WebhookPreset;
  endpoint: string;
  authHeader: string;
  customTag: string;
}

export const WEBHOOK_PRESETS: ReadonlyArray<{
  id: WebhookPreset;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    id: 'feishu',
    label: '飞书机器人',
    placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx',
    hint: '发送飞书群自定义机器人 text 消息',
  },
  {
    id: 'dingtalk',
    label: '钉钉机器人',
    placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=xxxxxxxx',
    hint: '发送钉钉群 markdown 消息（含关键词可填入自定义标签）',
  },
  {
    id: 'wecom',
    label: '企业微信机器人',
    placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxxxx',
    hint: '发送企业微信群 markdown 提醒',
  },
  {
    id: 'serverchan',
    label: 'Server酱',
    placeholder: 'https://sctapi.ftqq.com/SCTxxxxxxxx.send',
    hint: '通过 Server酱 Turbo 推送至微信服务号',
  },
  {
    id: 'bark',
    label: 'Bark 推送',
    placeholder: 'https://api.day.app/YOUR_DEVICE_KEY',
    hint: 'JSON POST 推送至 iOS/macOS Bark 客户端',
  },
  {
    id: 'custom',
    label: '自定义 JSON Webhook',
    placeholder: 'https://your-server.example.com/webhook/gacha',
    hint: 'POST 发送标准结构化 JSON，支持可选 Authorization 请求头',
  },
];

export function createDefaultWebhookConfig(): WebhookConfig {
  return {
    enabled: false,
    preset: 'feishu',
    endpoint: '',
    authHeader: '',
    customTag: '巡星历',
  };
}

export function buildWebhookPayload(
  config: WebhookConfig,
  urgentEvents: GameEvent[],
  nowMs: number = Date.now(),
): { title: string; summaryLines: string[]; bodyObj: Record<string, unknown> } {
  const tag = config.customTag.trim() || '巡星历';
  const title = `[${tag}] 二游活动防漏提醒测试（${urgentEvents.length} 项临期）`;

  const summaryLines =
    urgentEvents.length > 0
      ? urgentEvents.slice(0, 6).map((ev) => {
          const g = GAME_META_MAP[ev.gameId];
          const c = CATEGORY_META_MAP[ev.category];
          const t = computeEventTiming(ev, nowMs, false);
          return `- [${g.shortName}·${c.shortLabel}] ${ev.title}（${t.countdownLabel}，截止 ${formatBeijingShort(t.endMs)}）`;
        })
      : ['- 当前暂无 3 天内紧迫截止活动，这是一条 Webhook 连通性测试消息。'];

  const markdownText = `### ${title}\n\n${summaryLines.join('\n')}\n\n> 发送时间：${formatBeijingIso(nowMs)}`;
  const plainText = `${title}\n${summaryLines.join('\n')}\n发送时间：${formatBeijingIso(nowMs)}`;

  let bodyObj: Record<string, unknown>;
  switch (config.preset) {
    case 'feishu':
      bodyObj = { msg_type: 'text', content: { text: plainText } };
      break;
    case 'dingtalk':
      bodyObj = { msg_type: 'markdown', markdown: { title, text: markdownText } };
      break;
    case 'wecom':
      bodyObj = { msgtype: 'markdown', markdown: { content: markdownText } };
      break;
    case 'serverchan':
      bodyObj = { title, desp: markdownText };
      break;
    case 'bark':
      bodyObj = {
        title,
        body: summaryLines.join('\n'),
        group: tag,
      };
      break;
    case 'custom':
    default:
      bodyObj = {
        source: 'gacha-calendar',
        schemaVersion: '1.0.0',
        sentAt: formatBeijingIso(nowMs),
        tag,
        urgentCount: urgentEvents.length,
        summary: plainText,
        events: urgentEvents.slice(0, 10).map((ev) => ({
          id: ev.id,
          gameId: ev.gameId,
          category: ev.category,
          title: ev.title,
          startTime: ev.startTime,
          endTime: ev.endTime,
          redeemCodes: ev.redeemCodes,
        })),
      };
      break;
  }

  return { title, summaryLines, bodyObj };
}

export function buildCurlFallback(
  config: WebhookConfig,
  bodyObj: Record<string, unknown>,
): string {
  const endpoint = config.endpoint.trim() || 'https://example.com/webhook';
  const json = JSON.stringify(bodyObj).replace(/'/g, "'\\''");
  const authPart = config.authHeader.trim()
    ? ` -H "Authorization: ${config.authHeader.trim().replace(/"/g, '\\"')}"`
    : '';
  return `curl -X POST "${endpoint}" -H "Content-Type: application/json"${authPart} -d '${json}'`;
}

export interface WebhookTestResult {
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  message: string;
  responsePreview?: string;
  corsSuspected?: boolean;
  curlCommand: string;
}

export async function sendWebhookTest(
  config: WebhookConfig,
  urgentEvents: GameEvent[],
): Promise<WebhookTestResult> {
  const endpoint = config.endpoint.trim();
  const { bodyObj } = buildWebhookPayload(config, urgentEvents);
  const curlCommand = buildCurlFallback(config, bodyObj);

  if (!/^https?:\/\//i.test(endpoint)) {
    return {
      ok: false,
      latencyMs: 0,
      message: '请填写以 http:// 或 https:// 开头的有效 Webhook 地址。',
      curlCommand,
    };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (config.authHeader.trim()) {
      headers.Authorization = config.authHeader.trim();
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - start);
    const text = (await res.text()).slice(0, 400);
    return {
      ok: res.ok,
      statusCode: res.status,
      latencyMs,
      message: res.ok
        ? `推送成功（HTTP ${res.status}，耗时 ${latencyMs}ms）`
        : `目标返回错误状态 HTTP ${res.status}（耗时 ${latencyMs}ms）`,
      responsePreview: text || '(空响应体)',
      curlCommand,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    if (aborted) {
      return {
        ok: false,
        latencyMs,
        message: '请求超时（10s），请检查网络或代理设置。',
        curlCommand,
      };
    }
    return {
      ok: false,
      latencyMs,
      corsSuspected: true,
      message:
        '请求被浏览器拦截或网络不可达（多数群机器人接口不允许浏览器直连 CORS；打包为安卓原生 App 或复制下方 curl 命令在终端测试可绕过 CORS）。',
      curlCommand,
    };
  } finally {
    window.clearTimeout(timer);
  }
}
