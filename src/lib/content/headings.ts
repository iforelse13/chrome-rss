/**
 * 规整种子站详情页里的「栏目标题」。
 *
 * miobt 这类站点的详情页把每个栏目都做成 `<h2 class="title">`：
 *
 *     <h2 class="title">详情</h2>
 *     <h2 class="title">标签</h2>
 *     <h2 class="title">下载地址</h2>
 *     <h2 class="title">文件清单 文件总数：1，文件总大小：653.7MB，特征码：eaab…</h2>
 *
 * 原站点靠 CSS 把它们渲染成蓝色小栏目标签，但 Readability 以
 * `keepClasses: false` 提取会去掉类名，于是它们变成和正文章节标题
 * 同等大小的大字，在阅读器里非常突兀。
 *
 * 真正的正文小标题（STORY、STAFF 等）必须保留为标题，所以这里按
 * 「站点栏目标题白名单」+「文本明显偏长的元信息」两个条件降级。
 */

/** 固定文案的站点栏目标题，长度都很短，靠白名单识别 */
const SECTION_KEYWORDS = [
  '详情',
  '标签',
  '下载地址',
  '文件清单',
  '往期吐槽',
  '往期',
  '更多',
  '信息',
  '资源信息',
  '种子信息',
  '简介',
];

/** 标题里出现这些字样，说明是「标题 + 元信息」的混排 */
const METADATA_HINTS = /文件总数|文件总大小|特征码|announce|tracker/i;

/** 超过这个长度基本不可能是章节小标题 */
const LONG_HEADING_THRESHOLD = 40;

function isSectionHeading(text: string): boolean {
  if (LONG_HEADING_THRESHOLD <= text.length) return true;
  if (METADATA_HINTS.test(text)) return true;
  return SECTION_KEYWORDS.some(keyword => text.startsWith(keyword));
}

export function normalizeSectionHeadings(container: ParentNode): void {
  const headings = Array.from(
    container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')
  );

  for (const heading of headings) {
    const text = (heading.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (!isSectionHeading(text)) continue;

    // 站点栏目标签 / 元信息，换成语义中性的段落
    const paragraph = document.createElement('p');
    paragraph.className = 'article-meta-heading';
    while (heading.firstChild) {
      paragraph.appendChild(heading.firstChild);
    }
    heading.replaceWith(paragraph);
  }
}

/** 需要排在正文之后的附属栏目（详情区之前） */
const TRAILING_SECTION_LABEL = '文件清单';

/**
 * 把「文件清单」连同它的文件列表整体移到「详情」之后。
 *
 * 详情页的 DOM 顺序常常是：文件清单 → 详情 → 正文，
 * 阅读时先看到文件清单会打断正文，因此调整成 详情 → 正文 → 文件清单。
 */
export function relocateMetaSections(container: ParentNode): void {
  const headings = Array.from(
    container.querySelectorAll<HTMLElement>('p.article-meta-heading')
  );

  const fileListHeading = headings.find(heading =>
    (heading.textContent ?? '').trim().startsWith(TRAILING_SECTION_LABEL)
  );
  if (!fileListHeading) return;

  // 不再要求「详情」标题存在：Readability 经常把它当噪声丢掉，
  // 而文件清单本身仍需后移，否则会挡在正文前面。

  // 文件清单 = 标题 + 紧随其后的文件列表容器
  const nodesToMove: Element[] = [fileListHeading];
  const listSibling = fileListHeading.nextElementSibling;
  if (listSibling && listSibling.querySelector('li, ul, ol')) {
    nodesToMove.push(listSibling);
  }

  // 收尾的空 div（详情页常用占位分隔）一并带走
  const spacer = (nodesToMove[nodesToMove.length - 1].nextElementSibling ?? null);

  const parent = fileListHeading.parentNode;
  if (!parent) return;

  // 已经在末尾就不动，保证幂等
  const lastNode = nodesToMove[nodesToMove.length - 1];
  const isAlreadyLast =
    lastNode === parent.lastElementChild ||
    (!lastNode.nextElementSibling?.textContent?.trim() &&
      !lastNode.nextElementSibling?.querySelector('img, video'));
  if (isAlreadyLast) return;

  // 逐节移到整个正文（container）末尾，保证排在详情正文之后
  for (const node of nodesToMove) {
    parent.appendChild(node);
  }
  if (spacer && !spacer.textContent?.trim() && !spacer.querySelector('img, video')) {
    parent.appendChild(spacer);
  }
}
