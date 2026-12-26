export interface WebDavConfig {
  enabled: boolean;
  endpoint: string;
  username: string;
  remotePath: string;
}

export interface SyncBackupBundle {
  backupVersion: '1.0.0';
  exportedAt: string;
  manualEvents: unknown[];
  completions: Record<string, string>;
  preferences: unknown;
}

/**
 * Reserved SyncProvider interface for Phase 3/future WebDAV or cloud state synchronization.
 */
export interface SyncProvider {
  readonly kind: 'webdav';
  testConnection(config: WebDavConfig, password?: string): Promise<{ ok: boolean; message: string }>;
  push(config: WebDavConfig, bundle: SyncBackupBundle, password?: string): Promise<void>;
  pull(config: WebDavConfig, password?: string): Promise<SyncBackupBundle | null>;
}

export class WebDavSyncProviderStub implements SyncProvider {
  readonly kind = 'webdav' as const;

  async testConnection(config: WebDavConfig): Promise<{ ok: boolean; message: string }> {
    if (!config.endpoint.trim()) {
      return { ok: false, message: '请先填写 WebDAV 服务地址。' };
    }
    return {
      ok: false,
      message: 'WebDAV 同步接口已预留，具体传输与加密凭据将在后续阶段接入。',
    };
  }

  async push(): Promise<void> {
    throw new Error('WebDAV push 尚未启用');
  }

  async pull(): Promise<SyncBackupBundle | null> {
    return null;
  }
}
