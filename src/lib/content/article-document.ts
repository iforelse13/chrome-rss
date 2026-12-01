import type {
  Article,
  ArticleBlockType,
  ArticleContentSource,
  ArticleDocument,
  ArticleDocumentBlock,
} from '@/types';
import { recoverLazyMedia, resolveArticleUrls } from './media';
import { sanitizeArticleHtml } from './sanitize';
import { stripTrackerNoise } from './tracker-filter';
import { unprotectCloudflareEmails } from './email-protection';
import { normalizeSectionHeadings, relocateMetaSections } from './headings';

// 3: 还原 Cloudflare 混淆邮箱；tracker 噪音识别补充 annonuce 拼写与相邻裸链接块
export const ARTICLE_DOCUMENT_PIPELINE_VERSION = 3;

const ENTITY_TAG_PATTERN = /&lt;\s*(\/?\s*(?:img|br|hr|source|video|audio|picture|figure|figcaption|p|div|span|a|table|tbody|thead|tfoot|tr|td|th|ul|ol|li|h[1-6]|blockquote|pre|code|em|strong|b|i|u|s|del|ins|mark|sub|sup|iframe)\b)([^]*?)&gt;/gi;
// td/th 参与分块是为了让表格内容也能被翻译（见 article-document.test.ts 的
// 「preserves document structure when rendering translations」用例）。
// 代价是同一行里「图标 + 文件名」会被拆成两个块，视觉上分离，
// 那部分改在渲染层用 CSS 处理。
const BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td,th';

/**
 * 选择用于渲染的正文来源。
 *
 * 不再无条件优先 fullContent：RSS 的 description 常常本身就带完整图片和
 * staff 信息（种子站尤其如此，实测单条可达 5900 字符、7 张图），而
 * Readability 抓取详情页时反而可能只留下很短的片段。
 * 直接让 fullContent 覆盖会丢内容，因此按信息量择优。
 *
 * 但短文本之间的字符差（比如 7 对 11）不代表质量差异，所以只在差距超过
 * 阈值时才改选来源，阈值内保持候选顺序（fullContent → content → description）。
 */
/** 用于去重的文本指纹：去掉标签与空白后取前若干字符 */
function textFingerprint(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, '')
    .slice(0, 120);
}

/**
 * 把「抓取的全文」和「RSS 原文」合并成一份。
 *
 * 实测种子站上两者内容并不重叠：抓取全文来自详情页，含封面图与正文；
 * RSS description 则是发布组写入的元数据（分辨率、编码、字幕格式）。
 * 任意选一个都会丢信息，因此拼接起来，只去掉明显重复的段落。
 *
 * 顺序：抓取全文在前（通常是更完整的正文），RSS 补充在后。
 */
export function mergeArticleContent(
  fullContent: string | undefined,
  rssHtml: string | undefined
): string {
  const full = fullContent?.trim();
  const rss = rssHtml?.trim();

  if (!full) return rss ?? '';
  if (!rss) return full;

  const fullFingerprint = textFingerprint(full);
  const rssFingerprint = textFingerprint(rss);

  // 一方完整包含另一方时不必拼接
  if (fullFingerprint && rssFingerprint) {
    if (fullFingerprint.startsWith(rssFingerprint) || rssFingerprint.startsWith(fullFingerprint)) {
      return full.length >= rss.length ? full : rss;
    }
  }

  // 逐个块比对，跳过在全文里已经出现过的 RSS 段落
  const fullBlocks = new Set(
    full
      .split(/<\/(?:p|div|li|h[1-6]|blockquote|pre)>/i)
      .map(block => textFingerprint(block))
      .filter(Boolean)
  );

  const rssOnly = rss
    .split(/(?=<(?:p|div|ul|ol|h[1-6]|blockquote|pre|table)\b)/i)
    .filter(chunk => {
      const fingerprint = textFingerprint(chunk);
      return fingerprint && !fullBlocks.has(fingerprint);
    })
    .join('')
    .trim();

  if (!rssOnly) return full;

  return `${full}\n<hr />\n${rssOnly}`;
}

export function selectArticleContent(article: Article): {
  source: ArticleContentSource;
  html: string;
} | null {
  // RSS 侧的正文：content 优先（同样内容时它更结构化），其次 description
  const rssHtml = article.content?.trim() ? article.content : article.description;
  const fullHtml = article.fullContent?.trim() ? article.fullContent : undefined;

  // 抓到全文时与 RSS 内容合并，避免任一方的独有信息被丢弃
  if (fullHtml && rssHtml?.trim()) {
    const merged = mergeArticleContent(fullHtml, rssHtml);
    return { source: 'fullContent', html: merged };
  }

  if (fullHtml) return { source: 'fullContent', html: fullHtml };
  if (rssHtml?.trim()) {
    return { source: article.content?.trim() ? 'content' : 'description', html: rssHtml };
  }
  return null;
}

function normalizeText(value: string): string {
  return value.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

function blockTypeFor(element: Element): ArticleBlockType {
  const tag = element.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'li') return 'list-item';
  if (tag === 'blockquote') return 'blockquote';
  if (tag === 'pre') return 'code';
  if (tag === 'figcaption') return 'caption';
  if (tag === 'td' || tag === 'th') return 'table-cell';
  return 'paragraph';
}

export async function hashText(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function assignBlocks(container: HTMLElement): Promise<ArticleDocumentBlock[]> {
  let elements = Array.from(container.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  if (elements.length === 0) {
    elements = Array.from(container.children).filter(
      (element): element is HTMLElement => element instanceof HTMLElement && !!normalizeText(element.textContent || '')
    );
  }

  const occurrences = new Map<string, number>();
  const blocks: ArticleDocumentBlock[] = [];

  for (const element of elements) {
    const text = normalizeText(element.textContent || '');
    if (!text) continue;
    const type = blockTypeFor(element);
    const textHash = (await hashText(`${type}\n${text}`)).slice(0, 12);
    const occurrence = (occurrences.get(textHash) || 0) + 1;
    occurrences.set(textHash, occurrence);
    const id = `b-${textHash}-${occurrence}`;
    element.setAttribute('data-block-id', id);
    blocks.push({ id, type, text, html: element.innerHTML, order: blocks.length });
  }

  return blocks;
}

function calculateCompleteness(
  source: ArticleContentSource,
  textLength: number,
  imageCount: number,
  restoredImageCount: number
): ArticleDocument['completeness'] {
  const reasons: string[] = [];
  if (source === 'description') reasons.push('当前仅获取到文章摘要');
  if (textLength < 500) reasons.push('正文内容较短，可能不完整');
  if (restoredImageCount > 0) reasons.push(`已恢复 ${restoredImageCount} 个懒加载图片资源`);

  const level = source === 'description' || textLength < 500
    ? 'low'
    : source === 'content' || textLength < 1500
      ? 'medium'
      : 'high';

  return { level, reasons, imageCount, restoredImageCount };
}

export function buildTranslatedDocumentHtml(
  document: ArticleDocument,
  translations: Map<string, string>,
  mode: 'translated' | 'bilingual'
): string {
  const container = window.document.createElement('div');
  container.innerHTML = document.canonicalHtml;

  container.querySelectorAll<HTMLElement>('[data-block-id]').forEach(block => {
    const blockId = block.dataset.blockId;
    const translatedText = blockId ? translations.get(blockId) : undefined;
    if (!translatedText) return;

    if (mode === 'translated') {
      const media = Array.from(block.querySelectorAll(':scope > img, :scope > picture, :scope > video, :scope > figure'))
        .map(element => element.cloneNode(true));
      block.replaceChildren(...media, window.document.createTextNode(translatedText));
      block.classList.add('article-translation-block');
      return;
    }

    const translation = window.document.createElement(block.matches('li') ? 'li' : 'div');
    translation.className = 'article-translation-block';
    translation.textContent = translatedText;
    if (block.matches('li')) {
      translation.classList.add('article-translation-list-item');
      block.insertAdjacentElement('afterend', translation);
    } else if (block.matches('td, th')) {
      block.appendChild(translation);
    } else {
      block.insertAdjacentElement('afterend', translation);
    }
  });

  return container.innerHTML;
}

export async function buildArticleDocument(article: Article): Promise<ArticleDocument | null> {
  const selected = selectArticleContent(article);
  if (!selected) return null;

  const container = document.createElement('div');
  // 先清洗再解析。
  // 远程 HTML 里可能带 onerror/onclick 这类行内事件，一旦赋给 innerHTML，
  // 浏览器就会尝试编译它们，在扩展的 CSP 下报
  // "Executing inline event handler violates the Content Security Policy"。
  // 清洗后剩下的标签属性都是白名单内的，后续几步再解析就不会触发违规。
  container.innerHTML = sanitizeArticleHtml(selected.html.replace(ENTITY_TAG_PATTERN, '<$1$2>'));
  // Cloudflare 混淆的邮箱要先还原，否则清洗后只剩 "[email protected]"
  container.innerHTML = unprotectCloudflareEmails(container.innerHTML);
  // 种子站的 tracker 列表对阅读无价值，先摘掉再进管线
  container.innerHTML = stripTrackerNoise(container.innerHTML);
  // 「文件清单 + 文件总数 + 特征码」这类标题与元信息混排的标题降级为段落，
  // 否则整行会按 h2 字号显示
  normalizeSectionHeadings(container);
  // 「文件清单」是附属信息，移到正文之后，避免打断阅读
  relocateMetaSections(container);
  const mediaStats = recoverLazyMedia(container);
  if (article.link) resolveArticleUrls(container, article.link);
  // 恢复懒加载媒体、解析相对链接可能引入新属性，收尾再洗一次
  container.innerHTML = sanitizeArticleHtml(container.innerHTML);

  const blocks = await assignBlocks(container);
  const normalizedText = blocks.map(block => `${block.type}\n${block.text}`).join('\n\n');
  const contentHash = await hashText(
    `${ARTICLE_DOCUMENT_PIPELINE_VERSION}\n${selected.source}\n${normalizedText}`
  );
  const now = Date.now();
  const textLength = blocks.reduce((total, block) => total + block.text.length, 0);

  return {
    articleId: article.id,
    source: selected.source,
    canonicalHtml: container.innerHTML,
    blocks,
    contentHash,
    pipelineVersion: ARTICLE_DOCUMENT_PIPELINE_VERSION,
    textLength,
    completeness: calculateCompleteness(
      selected.source,
      textLength,
      mediaStats.imageCount,
      mediaStats.restoredImageCount
    ),
    createdAt: now,
    updatedAt: now,
  };
}
