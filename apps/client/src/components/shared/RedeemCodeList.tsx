import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyTextToClipboard } from '@/platform/clipboard';
import { useAppStore } from '@/stores/useAppStore';

export const RedeemCodeList: React.FC<{
  codes: string[];
  compact?: boolean;
}> = ({ codes, compact = false }) => {
  const { showToast } = useAppStore();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopy = async (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedCode(code);
      showToast(`已复制兑换码：${code}`, 'success');
      window.setTimeout(() => {
        setCopiedCode((cur) => (cur === code ? null : cur));
      }, 1800);
    } else {
      showToast('复制失败，请手动长按选中复制', 'error');
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {codes.map((code) => {
        const isCopied = copiedCode === code;
        return (
          <button
            key={code}
            type="button"
            onClick={(e) => void handleCopy(code, e)}
            className={`group inline-flex items-center gap-1.5 rounded-md border border-line bg-subtle font-mono font-semibold text-ink transition-colors hover:border-brand hover:bg-brand-soft active:scale-[0.98] ${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
            }`}
            title="点击一键复制兑换码"
          >
            <span>{code}</span>
            {isCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3 w-3 text-ink-muted group-hover:text-brand" />
            )}
          </button>
        );
      })}
    </div>
  );
};
