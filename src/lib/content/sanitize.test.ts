// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { stripInlineEventHandlers } from './sanitize';

describe('stripInlineEventHandlers', () => {
  it('移除双引号包裹的行内事件', () => {
    const html = `<img src="a.jpg" onerror="alert(1)">`;
    const result = stripInlineEventHandlers(html);

    expect(result).not.toContain('onerror');
    expect(result).toContain('src="a.jpg"');
  });

  it('移除单引号包裹的行内事件', () => {
    const html = `<p onclick='evil()'>正文</p>`;
    const result = stripInlineEventHandlers(html);

    expect(result).not.toContain('onclick');
    expect(result).toContain('正文');
  });

  it('移除无引号的行内事件', () => {
    const html = `<img src=a.jpg onerror=alert(1)>`;
    const result = stripInlineEventHandlers(html);

    expect(result).not.toContain('onerror');
    expect(result).toContain('src=a.jpg');
  });

  it('处理多个行内事件', () => {
    const html = `<img src="a.jpg" onerror="e()" onload="l()" onclick="c()">`;
    const result = stripInlineEventHandlers(html);

    expect(result).not.toMatch(/onerror|onload|onclick/i);
    expect(result).toContain('src="a.jpg"');
  });

  it('保留 href 里含 on 字样的正常属性', () => {
    const html = `<a href="https://example.com/one-onclick-test">链接</a>`;
    const result = stripInlineEventHandlers(html);

    expect(result).toContain('example.com/one-onclick-test');
  });

  it('保留 srcset / data-on 等非事件属性', () => {
    const html = `<img src="a.jpg" srcset="a2.jpg 2x" data-online="true">`;
    const result = stripInlineEventHandlers(html);

    expect(result).toContain('srcset');
    expect(result).toContain('data-online');
  });

  it('不含行内事件的 HTML 保持语义不变', () => {
    const html = `<p class="x">正文</p>`;
    expect(stripInlineEventHandlers(html)).toContain('正文');
  });

  it('空字符串不报错', () => {
    expect(stripInlineEventHandlers('')).toBe('');
  });
});
