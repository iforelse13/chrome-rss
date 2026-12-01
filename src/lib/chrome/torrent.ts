import type { Article, FeedEnclosure } from '@/types';

const TORRENT_MIME = 'application/x-bittorrent';
const TORRENT_EXT_PATTERN = /\.torrent(?:[?#].*)?$/i;

/** 文件名上限，防止超长标题生成无法保存的文件名 */
const MAX_FILENAME_LENGTH = 180;
const FALLBACK_FILENAME = 'download';

type TorrentSource = Pick<Article, 'enclosures'> | { enclosures?: FeedEnclosure[] };

/**
 * 从附件里挑出种子地址。
 *
 * 判定顺序：
 * 1. `type` 为 `application/x-bittorrent` —— miobt 的跳转链接没有 .torrent 后缀，只能靠 type
 * 2. URL 以 `.torrent` 结尾 —— nyaa 的 enclosure 不带 type
 */
export function pickTorrentUrl(source: TorrentSource): string | undefined {
  const enclosures = source.enclosures ?? [];

  const byMime = enclosures.find(
    enclosure => enclosure.type?.toLowerCase() === TORRENT_MIME && enclosure.url
  );
  if (byMime) return byMime.url;

  const byExtension = enclosures.find(
    enclosure => enclosure.url && TORRENT_EXT_PATTERN.test(enclosure.url)
  );
  return byExtension?.url;
}

/** 把标题变成可安全保存的文件名（不含扩展名） */
export function sanitizeTorrentFilename(input: string): string {
  const cleaned = input
    // 文件系统保留字符：Windows 最严格，一并按它来
    .replace(/[/\\:*?"<>|]/g, ' ')
    // 控制字符
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return FALLBACK_FILENAME;

  return cleaned.length > MAX_FILENAME_LENGTH
    ? cleaned.slice(0, MAX_FILENAME_LENGTH).trim()
    : cleaned;
}

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 字节数转人类可读；未知返回 undefined，避免显示误导性的 "0 B" */
export function formatFileSize(bytes: number | undefined): string | undefined {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return undefined;
  if (bytes === 0) return '0 B';

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < SIZE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const digits = unitIndex === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${SIZE_UNITS[unitIndex]}`;
}

/**
 * 触发种子下载。
 *
 * 用普通 `<a>` 点击而非 `chrome.downloads`：
 * 三个目标站都返回 `Content-Disposition: attachment`，
 * 浏览器会自动下载并采用服务端给的 .torrent 文件名。
 */
export function downloadTorrent(url: string, title: string): void {
  const link = document.createElement('a');
  link.href = url;
  // download 属性在跨域时会失效，但服务端的 attachment 头仍然生效
  link.download = `${sanitizeTorrentFilename(title)}.torrent`;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** 复制文本到剪贴板；返回是否成功 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 回退到 execCommand
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
