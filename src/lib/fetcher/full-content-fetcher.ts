import { Readability } from '@mozilla/readability';
import { recoverLazyMedia, resolveArticleUrls } from '@/lib/content/media';
import { sanitizeArticleHtml, stripInlineEventHandlers } from '@/lib/content/sanitize';

/**
 * Detects the character encoding from an ArrayBuffer by inspecting HTTP Content-Type
 * and HTML meta tags, with fallback to UTF-8.
 */
function detectEncoding(buffer: ArrayBuffer, contentType: string): string {
  const charsetMatch = /charset=([^\s;]+)/i.exec(contentType);
  let encoding = charsetMatch?.[1] ?? 'utf-8';

  // Sniff the first 2 KB for meta charset declarations
  const sniff = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 2048));
  const metaCharset =
    /charset=["']?([^\s"';>]+)/i.exec(sniff)?.[1] ??
    /<meta[^>]+http-equiv=["']?content-type["'][^>]+content=["'][^"']*charset=([^\s"';>]+)/i.exec(sniff)?.[1];
  if (metaCharset) {
    encoding = metaCharset;
  }

  // Normalize common CJK encoding aliases that TextDecoder doesn't accept directly
  const enc = encoding.toLowerCase().trim();
  if (enc === 'gbk' || enc === 'gb2312' || enc === 'gb_2312-80') return 'gb18030';
  return enc || 'utf-8';
}

/**
 * Fetches the full article content from the given URL using @mozilla/readability
 * to extract only the main article body, stripping ads, navigation and boilerplate.
 * Returns cleaned inner HTML.
 */
export async function fetchFullContent(url: string): Promise<string> {
  const response = await fetch(url, {
    // 带上 cookie：miobt 这类站点会先用 302 把请求引到 /public/html/start/
    // 并下发 return_url cookie，不带 cookie 时永远拿不到详情正文，
    // 表现就是「有的文章信息抓不全」。扩展已有 <all_urls> 权限。
    credentials: 'include',
    headers: { Accept: 'text/html,application/xhtml+xml' },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }

  const buffer = await response.arrayBuffer();
  const encoding = detectEncoding(buffer, response.headers.get('content-type') ?? '');

  let html: string;
  try {
    html = new TextDecoder(encoding).decode(buffer);
  } catch {
    html = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  }

  const parser = new DOMParser();
  // 必须在解析前剥离行内事件：DOMParser 一解析 onerror/onclick 就会
  // 尝试编译，在扩展 CSP 下直接报违规。远程页面里这类属性很常见。
  const doc = parser.parseFromString(stripInlineEventHandlers(html), 'text/html');

  // Resolve the effective base URL (honours <base href> if present)
  const baseHref = doc.querySelector('base[href]')?.getAttribute('href');
  const resolvedBase = baseHref ? new URL(baseHref, url).href : url;

  // Set the document URL so Readability can resolve relative links internally
  Object.defineProperty(doc, 'documentURI', { value: resolvedBase, configurable: true });
  Object.defineProperty(doc, 'baseURI', { value: resolvedBase, configurable: true });

  // Restore lazy-loaded media before Readability removes source-specific attributes.
  recoverLazyMedia(doc);
  resolveArticleUrls(doc, resolvedBase);

  const reader = new Readability(doc, { keepClasses: false });
  const article = reader.parse();

  if (!article || !article.content) {
    throw new Error('Readability could not extract article content');
  }

  // Readability returns a self-contained HTML fragment; resolve any remaining relative URLs.
  // 先清洗再赋给 innerHTML：远程内容带 onerror/onclick 时，innerHTML 赋值会让浏览器
  // 立刻尝试编译它们，在扩展 CSP 下报 "Executing inline event handler violates ..."。
  const wrapper = document.createElement('div');
  wrapper.innerHTML = sanitizeArticleHtml(article.content);
  resolveArticleUrls(wrapper, resolvedBase);

  return wrapper.innerHTML;
}
