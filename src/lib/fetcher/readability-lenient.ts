import { Readability } from '@mozilla/readability';

/**
 * 优先按「正文容器」提取，失败时回退到 Readability。
 *
 * 背景：种子站详情页把正文放在固定容器里（如 miobt 的 `div.intro`），
 * 但该容器前面常有一段「详情」标题 + 空二维码占位 div。Readability 会把
 * 这种「孤立标题 + 空块 + 大段内容」的结构判成页脚噪声而整体丢弃，
 * 结果就是标题没了、正文图片也没了。
 *
 * 因此先直接抓已知的正文容器；命中率更高，也不会被去噪规则误伤。
 */

/** 常见的正文容器选择器，按优先级排列 */
const CONTENT_SELECTORS = [
  'div.intro',
  '.torrent-intro',
  '#intro',
  'div.introduction',
  'article',
  'main',
];

/** 纯文本过短的容器不当作正文，避免抓到空壳 */
const MIN_TEXT_LENGTH = 80;
/** 一张图折算的信息量，让以图为主的正文也能被选中 */
const IMAGE_WEIGHT = 120;

function textLength(element: Element): number {
  return (element.textContent ?? '').replace(/\s+/g, '').length;
}

/** 在所有候选容器里选信息量最大的一个 */
function pickRichestContainer(doc: Document): Element | null {
  let best: Element | null = null;
  let bestScore = 0;

  for (const selector of CONTENT_SELECTORS) {
    for (const element of Array.from(doc.querySelectorAll(selector))) {
      const score = textLength(element) + element.querySelectorAll('img').length * IMAGE_WEIGHT;
      if (score > bestScore) {
        best = element;
        bestScore = score;
      }
    }
  }

  if (!best || textLength(best) < MIN_TEXT_LENGTH) return null;
  return best;
}

/**
 * 提取正文 HTML。
 *
 * 返回的片段可能仍含相对链接，调用方需要用 resolveArticleUrls 再处理。
 */
export function extractArticleContent(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // 1) 已知正文容器优先
  const container = pickRichestContainer(doc);
  if (container) return container.innerHTML;

  // 2) 回退到 Readability
  try {
    const parsed = new Readability(doc, { keepClasses: false }).parse();
    if (parsed?.content) return parsed.content;
  } catch {
    // 继续兜底
  }

  // 3) 最后用整个 body
  return doc.body?.innerHTML ?? '';
}
