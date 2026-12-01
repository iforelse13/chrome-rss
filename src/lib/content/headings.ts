/**
 * 把「正文小标题里塞了元信息」的标题降级为普通段落。
 *
 * 种子站的详情页常把栏目标题和统计信息放在同一个标题元素里：
 *
 *     <h2 class="title">
 *       <span class="left">文件清单</span>
 *       <span class="right text_normal">文件总数：1，文件总大小：653.7MB，特征码：eaab…</span>
 *     </h2>
 *
 * 原站点靠 .text_normal 之类的小字号类把右侧信息压小，但 Readability 以
 * `keepClasses: false` 提取会把类名去掉，于是整行按 h2 的字号渲染，
 * 在阅读器里变成格外刺眼的大字。
 *
 * 这里只把「文本明显偏长」的标题降级，真正的章节小标题（如 STAFF、STORY）
 * 保持原样。
 */

/** 超过这个长度基本可以判定是「标题 + 元信息」的混排 */
const METADATA_LENGTH_THRESHOLD = 24;

export function demoteMetadataHeadings(container: ParentNode): void {
  const headings = Array.from(
    container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')
  );

  for (const heading of headings) {
    const text = (heading.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    if (!text) continue;
    if (text.length < METADATA_LENGTH_THRESHOLD) continue;

    // 长文本不可能是正经小标题，换成语义中性的段落
    const paragraph = document.createElement('p');
    paragraph.className = 'article-meta-heading';
    while (heading.firstChild) {
      paragraph.appendChild(heading.firstChild);
    }
    heading.replaceWith(paragraph);
  }
}
