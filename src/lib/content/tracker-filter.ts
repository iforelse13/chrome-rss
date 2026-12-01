/**
 * 清理正文里的 BT tracker 噪音。
 *
 * 动漫种子站的发布正文常带一大段 tracker 地址列表（Announce / Announce list），
 * 对阅读毫无价值，还会把正文撑得很长。这些内容只在部分发布组的文章里出现，
 * 因为是否粘贴由发布者自己决定。
 */

/** 单独一行就是 tracker 地址；允许带端口和任意路径段 */
const TRACKER_LINE_PATTERN =
  /^(?:udp|https?|wss?):\/\/[^\s/]+(?::\d+)?(?:\/[^\s]*)?\/announce\/?$/i;

/** 只匹配「Announce」「Announce list:」这类纯标签段落，避免误伤 Announcement 这种正常单词 */
const ANNOUNCE_LABEL_PATTERN = /^announce(?:\s*list)?\s*[:：]?$/i;

/** 「Tracker + 超展开 一超还原」这类分组小标题 */
const TRACKER_HEADING_PATTERN = /tracker\s*[+＋]|超展开/i;

function isTrackerText(rawText: string): boolean {
  const text = rawText.replace(/\u00a0/g, ' ').trim();
  if (!text) return false;

  if (ANNOUNCE_LABEL_PATTERN.test(text)) return true;
  if (TRACKER_LINE_PATTERN.test(text)) return true;
  if (TRACKER_HEADING_PATTERN.test(text) && text.length < 80) return true;

  return false;
}

/** 段落里混着正常文字和 tracker 地址：只删 tracker 那几行 */
function stripTrackerLinesFromTextNode(textNode: Text): void {
  const lines = textNode.textContent?.split(/\r?\n/) ?? [];
  if (lines.length === 0) return;

  const kept = lines.filter(line => !TRACKER_LINE_PATTERN.test(line.replace(/\u00a0/g, ' ').trim()));
  if (kept.length === lines.length) return;

  const remaining = kept.join('\n').trim();
  if (remaining) {
    textNode.textContent = remaining;
  } else {
    textNode.remove();
  }
}

export function stripTrackerNoise(html: string): string {
  if (!html.trim()) return html;

  const template = document.createElement('template');
  template.innerHTML = html;

  // 先把「整段都是 tracker」的元素删掉
  for (const element of Array.from(template.content.querySelectorAll('p, div, li, pre, span, h1, h2, h3, h4, h5, h6, td'))) {
    if (isTrackerText(element.textContent ?? '')) {
      element.remove();
    }
  }

  // 再处理「段落里混着 tracker 行」的情况，删除对应文本行
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }
  for (const textNode of textNodes) {
    stripTrackerLinesFromTextNode(textNode);
  }

  // 清掉因为删元素留下的空段落
  for (const element of Array.from(template.content.querySelectorAll('p, div, li, span'))) {
    if (!element.textContent?.trim() && !element.querySelector('img, video, audio, iframe, br')) {
      element.remove();
    }
  }

  return template.innerHTML;
}
