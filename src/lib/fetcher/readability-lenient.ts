import { Readability } from '@mozilla/readability';

/**
 * 优先按「正文容器」提取，失败时回退到 Readability。
 *
 * 背景一：种子站详情页把正文放在固定容器里（如 miobt 的 `div.intro`），
 * 但它前面常有一段「详情」标题 + 空二维码占位。Readability 会把这种
 * 「孤立标题 + 空块 + 大段内容」判成页脚噪声整体丢弃，导致标题和配图一起消失。
 *
 * 背景二：只提取 `div.intro` 本身还不够 —— 栏目标题（详情、文件清单）
 * 是它的**兄弟节点**，同属一个外层容器。所以要向上提升到能同时容纳
 * 标题与正文的那一层，否则标题会缺。
 *
 * 因此：先定位正文容器，再向上找共同父级，最后才回退 Readability。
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
/** 向上提升的最大层数，防止一路提到 body 把导航也带进来 */
const MAX_ASCEND = 2;

/** 侧栏 / 导航类容器，永远不纳入正文 */
const EXCLUDED_SELECTOR = [
  'nav', 'aside', 'footer',
  '.sidebar', '.side', '.nav', '.menu', '.recommend', '.related',
  '.qrcode_enlarged', '.sf-hidden',
].join(',');

function textLength(element: Element): number {
  return (element.textContent ?? '').replace(/\s+/g, '').length;
}

function scoreElement(element: Element): number {
  return textLength(element) + element.querySelectorAll('img').length * IMAGE_WEIGHT;
}

/** 在候选容器里选信息量最大的一个 */
function pickRichestContainer(doc: Document): Element | null {
  let best: Element | null = null;
  let bestScore = 0;

  for (const selector of CONTENT_SELECTORS) {
    for (const element of Array.from(doc.querySelectorAll(selector))) {
      if (element.closest(EXCLUDED_SELECTOR)) continue;
      const score = scoreElement(element);
      if (score > bestScore) {
        best = element;
        bestScore = score;
      }
    }
  }

  // 判断门槛用综合信息量：以图为主的正文文字可能很少，
  // 只要有足够的图片也应视为正文。
  if (!best || scoreElement(best) < MIN_TEXT_LENGTH) return null;
  return best;
}

/**
 * 向上提升一到两层，把「栏目标题 + 正文」收进同一个可提取范围。
 *
 * 只在不引入明显无关内容（导航、侧栏）时才提升，并用信息量增幅佐证：
 * 提升后如果内容量没有显著增加，说明标题本就在里面，无需再提。
 */
function ascendToWrapper(container: Element): Element {
  let current = container;

  for (let i = 0; i < MAX_ASCEND; i += 1) {
    const parent = current.parentElement;
    if (!parent || parent === document.body || parent.tagName === 'BODY') break;
    if (parent.matches(EXCLUDED_SELECTOR) || parent.closest(EXCLUDED_SELECTOR)) break;

    // 只要父级确实多出内容（栏目标题、文件清单等）就提升。
    // 不设比例或绝对阈值：栏目标题往往只有两个字，增量极小，
    // 任何固定门槛都会把它们挡掉。安全性靠 MAX_ASCEND 与
    // EXCLUDED_SELECTOR 共同保证。
    if (scoreElement(parent) <= scoreElement(current)) break;

    current = parent;
  }

  return current;
}

/** 去掉不应出现在正文里的容器（二维码占位、隐藏块等） */
function pruneExcluded(root: Element): void {
  for (const element of Array.from(root.querySelectorAll(EXCLUDED_SELECTOR))) {
    if (element.classList.contains('sf-hidden') || element.classList.contains('qrcode_enlarged')) {
      element.remove();
    }
  }
}

/** 生成正文 HTML（已剪掉无关容器） */
function serialize(root: Element): string {
  const clone = root.cloneNode(true) as Element;
  pruneExcluded(clone);
  return clone.innerHTML;
}

/**
 * 提取正文 HTML。
 *
 * 返回的片段可能仍含相对链接，调用方需要用 resolveArticleUrls 再处理。
 */
export function extractArticleContent(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // 1) 已知正文容器 → 提升到共同父级
  const container = pickRichestContainer(doc);
  if (container) {
    return serialize(ascendToWrapper(container));
  }

  // 2) 回退 Readability
  try {
    const parsed = new Readability(doc, { keepClasses: false }).parse();
    if (parsed?.content) return parsed.content;
  } catch {
    // 继续兜底
  }

  // 3) 最后用整个 body
  return doc.body?.innerHTML ?? '';
}
