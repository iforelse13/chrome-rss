/**
 * 清理正文里的 BT tracker 噪音。
 *
 * 动漫种子站的发布正文常带一大段 tracker 地址列表（Announce / Announce list），
 * 对阅读毫无价值，还会把正文撑得很长。这些内容只在部分发布组的文章里出现，
 * 因为是否粘贴由发布者自己决定。
 */

/**
 * 单独一行就是 tracker 地址。
 *
 * 站内实际数据里常见三类写法：
 * - `.../announce`        标准写法
 * - `.../annonuce`        dmhy 上流传的拼写错误，占比很高
 * - `.../trackers_list`   部分组的追踪器列表链接
 */
const TRACKER_LINE_PATTERN =
  /^(?:udp|https?|wss?):\/\/[^\s/]+(?::\d+)?(?:\/[^\s]*)?\/(?:announce|annonuce|trackers?[_-]?list|announcement\/announce)\/?$/i;

/** 只匹配「Announce」「Announce list:」这类纯标签段落，避免误伤 Announcement 这种正常单词 */
const ANNOUNCE_LABEL_PATTERN = /^announce(?:\s*list)?\s*[:：]?$/i;

/** 「Tracker + 超展开 一超还原」这类分组小标题 */
const TRACKER_HEADING_PATTERN = /tracker\s*[+＋]|超展开/i;

/** 整行就是个裸 URL（既不是 tracker，也不含其它文字） */
const BARE_URL_LINE_PATTERN = /^(?:udp|https?|wss?):\/\/\S+$/i;

function isTrackerText(rawText: string): boolean {
  const text = rawText.replace(/\u00a0/g, ' ').trim();
  if (!text) return false;

  if (ANNOUNCE_LABEL_PATTERN.test(text)) return true;
  if (TRACKER_LINE_PATTERN.test(text)) return true;
  if (TRACKER_HEADING_PATTERN.test(text) && text.length < 80) return true;

  return false;
}

/** 整段只有裸 URL（可能多行），且不含其它文字 */
function isBareUrlBlock(rawText: string): boolean {
  const lines = rawText
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  return lines.length > 0 && lines.every(line => BARE_URL_LINE_PATTERN.test(line));
}

/**
 * 判断一个元素是否整段都是裸链接，且不属于需要保留的类型（云盘分享等）。
 *
 * 只删掉「与 tracker 块相邻」的裸链接块，避免误伤正文里单独出现的链接。
 */
function isRemovableBareUrlBlock(element: Element): boolean {
  if (!isBareUrlBlock(element.textContent ?? '')) return false;
  // 带语义链接的不动，比如云盘分享、正片下载页
  if (element.querySelector('a[href]')) return false;
  return true;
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

/**
 * 把用 <br> 硬换行拼起来的「伪段落」展开成独立元素。
 *
 * 种子站的 tracker 列表经常整块塞在一个 <p> 里，用 <br> 分隔每一行，
 * 这样按元素判断就识别不出单行 tracker。先拆开再走后续规则。
 */
function expandBrSeparatedBlocks(root: ParentNode): void {
  for (const element of Array.from(root.querySelectorAll('p, div, li, td'))) {
    if (!element.querySelector('br')) continue;

    // 只处理「全是裸 URL / tracker / 空行」的块，避免拆散正常排版
    const textLines = (element.textContent ?? '')
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);

    if (textLines.length === 0) continue;
    const allUrlLike = textLines.every(
      line => BARE_URL_LINE_PATTERN.test(line) || TRACKER_LINE_PATTERN.test(line)
    );
    if (!allUrlLike) continue;

    const replacement = document.createDocumentFragment();
    for (const line of textLines) {
      const p = document.createElement('p');
      p.textContent = line;
      replacement.appendChild(p);
    }
    element.replaceWith(replacement);
  }
}

export function stripTrackerNoise(html: string): string {
  if (!html.trim()) return html;

  const template = document.createElement('template');
  template.innerHTML = html;

  // 先把 <br> 拼接的多行 URL 块拆成独立段落，后续按元素判断才有效
  expandBrSeparatedBlocks(template.content);

  const CANDIDATE_SELECTOR = 'p, div, li, pre, span, h1, h2, h3, h4, h5, h6, td';

  // 第一轮：先记录「哪些裸链接块与 tracker 相邻」。
  // 必须在这一步就快照，否则等 tracker 元素被删掉后就找不到邻居了。
  const snapshot = Array.from(template.content.querySelectorAll(CANDIDATE_SELECTOR));
  const trackerAnchors = snapshot.filter(element => isTrackerText(element.textContent ?? ''));
  const bareUrlNeighbors = new Set<Element>();

  for (const element of snapshot) {
    if (!isRemovableBareUrlBlock(element)) continue;

    const isAdjacentToTracker = trackerAnchors.some(anchor => {
      if (anchor.parentElement !== element.parentElement) return false;
      const anchorIndex = snapshot.indexOf(anchor);
      const elementIndex = snapshot.indexOf(element);
      // 放宽到前后 3 个兄弟节点，中间可能夹着空段落或 <br> 拆出来的行
      return Math.abs(anchorIndex - elementIndex) <= 3;
    });

    if (isAdjacentToTracker) {
      bareUrlNeighbors.add(element);
    }
  }

  // 第二轮：整段就是 tracker 的元素直接删除
  for (const element of trackerAnchors) {
    element.remove();
  }

  // 第三轮：与 tracker 相邻的裸链接块一并删除
  for (const element of bareUrlNeighbors) {
    element.remove();
  }

  // 第三轮：段落里混着 tracker 行时，只删对应文本行
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }
  for (const textNode of textNodes) {
    stripTrackerLinesFromTextNode(textNode);
  }

  // 属性里残留的 tracker 地址（Readability 常把地址抄进 title）
  for (const element of Array.from(template.content.querySelectorAll('[title]'))) {
    const title = element.getAttribute('title')?.trim() ?? '';
    if (title && TRACKER_LINE_PATTERN.test(title.replace(/\s+/g, ' '))) {
      element.removeAttribute('title');
    }
  }

  // 清掉因为删元素留下的空段落
  for (const element of Array.from(template.content.querySelectorAll('p, div, li, span'))) {
    if (!element.textContent?.trim() && !element.querySelector('img, video, audio, iframe, br')) {
      element.remove();
    }
  }

  return template.innerHTML;
}
