import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Check, Copy, Download } from 'lucide-react';
import type { Article } from '@/types';
import { Button } from '@/components/ui/Button';
import {
  copyText,
  downloadTorrent,
  formatFileSize,
  pickTorrentUrl,
} from '@/lib/chrome/torrent';
import { cn } from '@/lib/utils';

interface TorrentActionsProps {
  article: Article;
}

/**
 * 种子下载条。
 *
 * 视觉上参考 Feedbro 的 enclosure caption：单行、紧凑、不抢正文视觉，
 * 但把「下载」和「复制磁力」做成明确按钮，因为这里的目标是高效挑种子。
 */
export const TorrentActions: React.FC<TorrentActionsProps> = ({ article }) => {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const torrentUrl = pickTorrentUrl(article);
  const magnet = article.magnets?.[0];
  const size = article.size ?? formatFileSize(article.enclosures?.[0]?.length);

  if (!torrentUrl && !magnet) return null;

  const handleCopy = async () => {
    if (!magnet) return;
    const ok = await copyText(magnet);
    setCopyState(ok ? 'copied' : 'failed');
    window.setTimeout(() => setCopyState('idle'), 2000);
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800/60">
      {torrentUrl && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => downloadTorrent(torrentUrl, article.title)}
          className="gap-1"
        >
          <Download className="h-4 w-4" />
          {t('articleReader.downloadTorrent')}
        </Button>
      )}

      {magnet && (
        <Button variant="ghost" size="sm" onClick={() => void handleCopy()} className="gap-1">
          {copyState === 'copied' ? (
            <Check className="h-4 w-4 text-green-600" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
          {copyState === 'copied'
            ? t('articleReader.magnetCopied')
            : copyState === 'failed'
              ? t('articleReader.magnetCopyFailed')
              : t('articleReader.copyMagnet')}
        </Button>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        {article.seeders !== undefined && (
          <span className="inline-flex items-center gap-0.5" title={t('articleReader.seeders')}>
            <ArrowUp
              className={cn(
                'h-3 w-3',
                // 做种多的更可靠，给一点视觉提示
                article.seeders >= 10 ? 'text-green-600' : 'text-gray-400'
              )}
            />
            {article.seeders}
          </span>
        )}
        {article.leechers !== undefined && (
          <span className="inline-flex items-center gap-0.5" title={t('articleReader.leechers')}>
            <ArrowDown className="h-3 w-3 text-gray-400" />
            {article.leechers}
          </span>
        )}
        {size && <span>{size}</span>}
        {article.category && (
          <span className="truncate" title={article.category}>
            {article.category}
          </span>
        )}
      </div>
    </div>
  );
};
