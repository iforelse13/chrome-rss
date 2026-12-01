/**
 * 还原 Cloudflare 的邮箱混淆。
 *
 * 开了 Email Address Obfuscation 的站点，源码里的邮箱会被替换成
 * `<a href="/cdn-cgi/l/email-protection#<hex>" class="__cf_email__">`，
 * 显示文本是 `[email protected]`，要靠页面上的 JS 才解码。
 * 阅读器不执行站点脚本，所以这里按 Cloudflare 的算法本地还原。
 */

/**
 * 匹配 Cloudflare 邮箱保护链接。
 *
 * 注意必须允许绝对 URL：Readability 提取正文时会把相对链接改写成
 * `https://站点/cdn-cgi/l/email-protection#<hex>`，只认 `/cdn-cgi/...`
 * 会全部漏掉。
 */
const CF_HREF_PATTERN = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+)?\/cdn-cgi\/l\/email-protection#([0-9a-f]+)$/i;

/** 显示文本仍是占位符时，从 data-cfemail 属性取 hex */
const CF_DATA_ATTR_SELECTOR = '[data-cfemail]';

/**
 * Cloudflare 解码算法：第一个字节是 key，其后每个字节与 key 异或。
 * 例如 `5f393a3a3b3d3e3c34…` → key=0x5f，0x39^0x5f=0x66('f')…
 */
function decodeCloudflareEmail(hex: string): string | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 4 || hex.length % 2 !== 0) {
    return null;
  }

  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }

  const key = bytes[0];
  const decoded = bytes
    .slice(1)
    .map(byte => String.fromCharCode(byte ^ key))
    .join('');

  // 解出来不像邮箱就放弃，避免把无关内容替换掉
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(decoded) ? decoded : null;
}

/**
 * 把 HTML 里所有 Cloudflare 混淆邮箱替换成可读文本。
 *
 * 只改 `<a>` 的显示文本，不动 href（原 href 指向 cf 的脚本接口，
 * 在扩展里没有意义，换成 mailto: 更实用）。
 */
export function unprotectCloudflareEmails(html: string): string {
  if (!html.includes('email-protection') && !html.includes('__cf_email__') && !html.includes('data-cfemail')) {
    return html;
  }

  const template = document.createElement('template');
  template.innerHTML = html;

  const handled = new Set<Element>();

  // 1) 常规情况：<a href=".../email-protection#<hex>">
  for (const anchor of Array.from(template.content.querySelectorAll('a[href]'))) {
    const href = anchor.getAttribute('href') ?? '';
    const match = CF_HREF_PATTERN.exec(href.trim());
    if (!match) continue;

    const email = decodeCloudflareEmail(match[1]);
    if (!email) continue;

    anchor.textContent = email;
    anchor.setAttribute('href', `mailto:${email}`);
    handled.add(anchor);
  }

  // 2) 兜底：Readability 可能只留下 span[data-cfemail]，href 已丢失
  for (const node of Array.from(template.content.querySelectorAll(CF_DATA_ATTR_SELECTOR))) {
    const hex = node.getAttribute('data-cfemail');
    if (!hex) continue;

    const email = decodeCloudflareEmail(hex);
    if (!email) continue;

    const anchor = node.closest('a');
    if (anchor && handled.has(anchor)) continue;

    if (anchor) {
      anchor.textContent = email;
      anchor.setAttribute('href', `mailto:${email}`);
      handled.add(anchor);
    } else {
      node.textContent = email;
    }
  }

  return template.innerHTML;
}
