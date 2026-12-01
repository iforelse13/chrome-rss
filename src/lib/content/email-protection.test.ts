// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { unprotectCloudflareEmails } from './email-protection';

/** 用 Cloudflare 的算法生成一段混淆 hex，保证测试数据自洽 */
function encodeCloudflareEmail(email: string, key = 0x5f): string {
  const keyHex = key.toString(16).padStart(2, '0');
  const body = Array.from(email)
    .map(char => (char.charCodeAt(0) ^ key).toString(16).padStart(2, '0'))
    .join('');
  return keyHex + body;
}

describe('unprotectCloudflareEmails', () => {
  it('还原被混淆的邮箱并替换为 mailto 链接', () => {
    const hex = encodeCloudflareEmail('sakurato@example.com');
    const html = `<p>邮箱：<a href="/cdn-cgi/l/email-protection#${hex}" rel="external nofollow"><span class="__cf_email__">[email protected]</span></a></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('sakurato@example.com');
    expect(result).not.toContain('[email protected]');
    expect(result).toContain('mailto:sakurato@example.com');
  });

  it('保留邮箱前后的正常正文', () => {
    const hex = encodeCloudflareEmail('a@b.com');
    const html = `<p>STAFF 信息</p><p>邮箱：<a href="/cdn-cgi/l/email-protection#${hex}">[email protected]</a></p><p>官网主页</p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('STAFF 信息');
    expect(result).toContain('a@b.com');
    expect(result).toContain('官网主页');
  });

  it('一段里有多个混淆邮箱时全部还原', () => {
    const hex1 = encodeCloudflareEmail('one@test.com');
    const hex2 = encodeCloudflareEmail('two@test.com', 0x3c);
    const html = `<p><a href="/cdn-cgi/l/email-protection#${hex1}">[email protected]</a> / <a href="/cdn-cgi/l/email-protection#${hex2}">[email protected]</a></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('one@test.com');
    expect(result).toContain('two@test.com');
  });

  it('没有混淆邮箱的 HTML 原样返回', () => {
    const html = `<p>普通正文，没有邮箱。</p>`;
    expect(unprotectCloudflareEmails(html)).toBe(html);
  });

  it('非法 hex 不解码，不破坏原始内容', () => {
    const html = `<a href="/cdn-cgi/l/email-protection#zzzz">[email protected]</a>`;
    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('[email protected]');
  });

  it('解码结果不是邮箱时不动它', () => {
    // 造一段异或后不是邮箱的 hex
    const hex = encodeCloudflareEmail('not-an-email');
    const html = `<a href="/cdn-cgi/l/email-protection#${hex}">[email protected]</a>`;
    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('[email protected]');
  });

  it('普通外链邮箱（mailto）不受影响', () => {
    const html = `<a href="mailto:hi@test.com">hi@test.com</a>`;
    expect(unprotectCloudflareEmails(html)).toContain('hi@test.com');
  });

  it('空字符串不报错', () => {
    expect(unprotectCloudflareEmails('')).toBe('');
  });
});

describe('unprotectCloudflareEmails 真实场景（Readability 改写过的 HTML）', () => {
  it('绝对 URL 形式的 email-protection 也能解码', () => {
    // Readability 会把相对路径改写成绝对 URL，这是实际管线里的形态
    const html = `<p>邮箱：<a href="https://www.miobt.com/cdn-cgi/l/email-protection#5f393a3a3b3d3e3c341f2c3d2c2a3d713c3032" rel="external nofollow"><span data-cfemail="5f393a3a3b3d3e3c341f2c3d2c2a3d713c3032">[email protected]</span></a></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('feedback@sbsub.com');
    expect(result).not.toContain('[email protected]');
    expect(result).toContain('mailto:feedback@sbsub.com');
  });

  it('href 已丢失、只剩 span[data-cfemail] 时仍能还原', () => {
    const html = `<p>邮箱：<span data-cfemail="5f393a3a3b3d3e3c341f2c3d2c2a3d713c3032">[email protected]</span></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('feedback@sbsub.com');
  });

  it('span 在 a 内但 a 的 href 不是 cf 链接时，仍按 data-cfemail 还原', () => {
    const html = `<p><a href="https://example.com/x"><span data-cfemail="5f393a3a3b3d3e3c341f2c3d2c2a3d713c3032">[email protected]</span></a></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('feedback@sbsub.com');
    expect(result).toContain('mailto:feedback@sbsub.com');
  });

  it('周边正常内容不受影响', () => {
    const html = `<p>STAFF</p><p>邮箱：<span data-cfemail="5f393a3a3b3d3e3c341f2c3d2c2a3d713c3032">[email protected]</span></p><p>樱都子主页：<a href="https://space.bilibili.com/904240">bilibili</a></p>`;

    const result = unprotectCloudflareEmails(html);

    expect(result).toContain('STAFF');
    expect(result).toContain('bilibili');
    expect(result).toContain('feedback@sbsub.com');
  });
});
