import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'a', 'abbr', 'audio', 'b', 'blockquote', 'br', 'caption', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'iframe', 'img', 'ins', 'kbd', 'li', 'mark',
  'ol', 'p', 'picture', 'pre', 's', 'samp', 'small', 'source', 'span', 'strong',
  'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u',
  'ul', 'video',
];

const ALLOWED_ATTR = [
  'alt', 'aria-label', 'class', 'colspan', 'controls', 'data-block-id', 'decoding',
  'height', 'href', 'loading', 'poster', 'preload', 'rel', 'rowspan', 'sizes', 'src',
  'srcset', 'target', 'title', 'type', 'width',
];

const URI_ATTRIBUTES = ['href', 'src', 'poster'];
// mailto: 允许保留 —— 稿件里的反馈邮箱还原后需要可点击
const SAFE_URI_PATTERN = /^(?:https?:|mailto:|data:image\/|blob:|#|\/|\.\/|\.\.\/)/i;

function removeUnsafeUris(node: Element): void {
  for (const attribute of URI_ATTRIBUTES) {
    const value = node.getAttribute(attribute)?.trim();
    if (value && !SAFE_URI_PATTERN.test(value)) {
      node.removeAttribute(attribute);
    }
  }

  const srcset = node.getAttribute('srcset');
  if (srcset) {
    const safeCandidates = srcset
      .split(',')
      .map(candidate => candidate.trim())
      .filter(candidate => {
        const [url] = candidate.split(/\s+/, 1);
        return SAFE_URI_PATTERN.test(url);
      });
    if (safeCandidates.length > 0) {
      node.setAttribute('srcset', safeCandidates.join(', '));
    } else {
      node.removeAttribute('srcset');
    }
  }
}

/**
 * 在字符串层面剥掉行内事件属性。
 *
 * 为什么不能交给 DOMPurify 处理：DOMPurify 内部用 `DOMParser` 解析输入，
 * 解析器一碰到 `onerror="..."` 这类属性就会尝试编译它，在扩展的 CSP
 * （script-src 'self'，不含 unsafe-inline / unsafe-hashes）下直接报
 * "Executing inline event handler violates the Content Security Policy"。
 * 也就是说违规在 sanitize 之前的解析阶段就已经产生了，事后再删属性没用。
 *
 * 所以必须先做一遍纯字符串裁剪，让带行内事件的 HTML 根本不进入任何解析器。
 */
export function stripInlineEventHandlers(html: string): string {
  if (!html) return html;

  return (
    html
      // 属性名以 on 开头且后面跟事件名，值可能是双引号、单引号或无引号。
      // 用 \b 前置断言避免误伤 data-online、srcset 这类本来就正常的属性。
      .replace(/\s+\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      // 兜底：漏网的 on*= 形式（例如被实体转义过）
      .replace(/\s+\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  );
}

export function sanitizeArticleHtml(html: string): string {
  // 先做字符串级剥离，避免行内事件进入 DOMPurify 内部的解析器
  const preCleaned = stripInlineEventHandlers(html);

  const clean = DOMPurify.sanitize(preCleaned, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: true,
    FORBID_TAGS: ['form', 'input', 'button', 'script', 'style', 'object', 'embed'],
  });

  const template = document.createElement('template');
  template.innerHTML = clean;
  template.content.querySelectorAll('*').forEach(node => {
    Array.from(node.attributes).forEach(attribute => {
      if (attribute.name.toLowerCase().startsWith('on')) {
        node.removeAttribute(attribute.name);
      }
    });
    removeUnsafeUris(node);
  });

  return template.innerHTML;
}
