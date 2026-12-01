const LAZY_SRC_ATTRIBUTES = [
  'data-src',
  'data-original',
  'data-lazy-src',
  'data-url',
  'data-image',
  'data-flickity-lazyload',
];

const LAZY_SRCSET_ATTRIBUTES = [
  'data-srcset',
  'data-lazy-srcset',
  'data-original-set',
];

const PLACEHOLDER_PATTERN = /(?:spacer|transparent|blank|placeholder)(?:[-_.]|$)/i;

function isPlaceholderSource(src: string | null): boolean {
  if (!src) return true;
  const normalized = src.trim();
  if (!normalized) return true;
  if (PLACEHOLDER_PATTERN.test(normalized)) return true;
  return /^data:image\/gif;base64,R0lGODlhAQABA/i.test(normalized);
}

function firstAttribute(element: Element, attributes: string[]): string | null {
  for (const attribute of attributes) {
    const value = element.getAttribute(attribute)?.trim();
    if (value) return value;
  }
  return null;
}

function resolveUrl(value: string, baseUrl: string): string {
  if (/^(?:data:|blob:|#)/i.test(value)) return value;
  return new URL(value, baseUrl).href;
}

/**
 * 把「图片托管站的页面链接」转成真正的图片直链。
 *
 * 有些文章直接把 imgur 的页面地址写进 <img src>（例如
 * `https://imgur.com/NJbDiPO`），这种地址返回的是 HTML 页面而不是图片，
 * <img> 永远加载不出来。imgur 的直链规则是 i.imgur.com/<id>.<ext>，
 * 但图床不会告诉我们真实扩展名，用 .jpg 作为兜底可以正常显示
 * （imgur 会按 id 返回对应图片）。
 */
export function normalizeImageHostUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  if (/^(?:data:|blob:)/i.test(rawUrl)) return '';

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return '';
  }

  if (!/^https?:$/.test(url.protocol)) return '';

  // imgur 单图页面：https://imgur.com/<id>，相册 /a/、/gallery/ 不处理
  if (/(^|\.)imgur\.com$/i.test(url.hostname) && !url.hostname.startsWith('i.')) {
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length === 1 && /^[A-Za-z0-9]+$/.test(segments[0])) {
      return `https://i.imgur.com/${segments[0]}.jpg`;
    }
  }

  return url.href;
}

/** 按逗号拆分 srcset，但跳过 data: URI 内部的逗号（base64 里很常见） */
function splitSrcsetCandidates(value: string): string[] {
  const candidates: string[] = [];
  let current = '';
  let inDataUri = false;

  for (const char of value) {
    if (char === ',' && !inDataUri) {
      candidates.push(current);
      current = '';
      continue;
    }
    current += char;
    // data: 开头的候选要到空白（描述符）结束前都算同一段
    if (current.trimStart().toLowerCase().startsWith('data:')) {
      inDataUri = !/\s/.test(current.replace(/^\s*data:[^,]*,/i, 'X'));
    }
  }
  if (current) candidates.push(current);
  return candidates;
}

function resolveSrcset(value: string, baseUrl: string): string {
  return splitSrcsetCandidates(value)
    .map(candidate => {
      const parts = candidate.trim().split(/\s+/);
      if (!parts[0]) return '';
      try {
        parts[0] = resolveUrl(parts[0], baseUrl);
      } catch {
        return candidate.trim();
      }
      return parts.join(' ');
    })
    .filter(Boolean)
    .join(', ');
}

export interface MediaRecoveryStats {
  imageCount: number;
  restoredImageCount: number;
}

export function recoverLazyMedia(container: ParentNode): MediaRecoveryStats {
  let restoredImageCount = 0;

  container.querySelectorAll<HTMLImageElement>('img').forEach(image => {
    const currentSrc = image.getAttribute('src');
    const lazySrc = firstAttribute(image, LAZY_SRC_ATTRIBUTES);
    if (lazySrc && isPlaceholderSource(currentSrc)) {
      image.setAttribute('src', lazySrc);
      restoredImageCount += 1;
    }

    if (!image.getAttribute('srcset')) {
      const lazySrcset = firstAttribute(image, LAZY_SRCSET_ATTRIBUTES);
      if (lazySrcset) {
        image.setAttribute('srcset', lazySrcset);
        restoredImageCount += 1;
      }
    }
  });

  container.querySelectorAll<HTMLSourceElement>('picture source').forEach(source => {
    if (!source.getAttribute('srcset')) {
      const lazySrcset = firstAttribute(source, LAZY_SRCSET_ATTRIBUTES);
      if (lazySrcset) source.setAttribute('srcset', lazySrcset);
    }
    if (!source.getAttribute('src')) {
      const lazySrc = firstAttribute(source, LAZY_SRC_ATTRIBUTES);
      if (lazySrc) source.setAttribute('src', lazySrc);
    }
  });

  container.querySelectorAll<HTMLElement>('noscript').forEach(noscript => {
    const template = document.createElement('template');
    template.innerHTML = noscript.textContent || '';
    const replacement = template.content.querySelector('picture, img');
    if (!replacement) return;

    const previous = noscript.previousElementSibling;
    if (previous instanceof HTMLImageElement && isPlaceholderSource(previous.getAttribute('src'))) {
      previous.replaceWith(replacement);
      restoredImageCount += 1;
    } else if (!previous?.matches('picture, img')) {
      noscript.before(replacement);
      restoredImageCount += 1;
    }
    noscript.remove();
  });

  return {
    imageCount: container.querySelectorAll('img').length,
    restoredImageCount,
  };
}

export function resolveArticleUrls(container: ParentNode, baseUrl: string): void {
  container.querySelectorAll<HTMLElement>('[src], [href], [poster]').forEach(element => {
    for (const attribute of ['src', 'href', 'poster']) {
      const value = element.getAttribute(attribute);
      if (!value || (attribute === 'href' && value.startsWith('#'))) continue;
      try {
        let resolved = resolveUrl(value, baseUrl);
        // <img src> 指向图床页面时换成直链，否则拿到的是 HTML 而非图片
        if (attribute === 'src' && element.tagName.toLowerCase() === 'img') {
          resolved = normalizeImageHostUrl(resolved) || resolved;
        }
        element.setAttribute(attribute, resolved);
      } catch {
        element.removeAttribute(attribute);
      }
    }
  });

  container.querySelectorAll<HTMLElement>('[srcset]').forEach(element => {
    const srcset = element.getAttribute('srcset');
    if (srcset) element.setAttribute('srcset', resolveSrcset(srcset, baseUrl));
  });
}
