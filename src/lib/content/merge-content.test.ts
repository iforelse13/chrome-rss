// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mergeArticleContent } from './article-document';

describe('mergeArticleContent 合并 RSS 与抓取全文', () => {
  it('两者都有内容时合并，且都保留', () => {
    const rss = '<p>RSS 独有：分辨率 1080P</p>';
    const full = '<p>抓取独有：详情页正文</p><img src="https://e.test/a.jpg">';

    const merged = mergeArticleContent(full, rss);

    expect(merged).toContain('1080P');
    expect(merged).toContain('详情页正文');
    expect(merged).toContain('a.jpg');
  });

  it('重复的段落只保留一份', () => {
    const shared = '<p>这段两边都有</p>';
    const rss = shared + '<p>RSS 独有</p>';
    const full = shared + '<p>抓取独有</p>';

    const merged = mergeArticleContent(full, rss);

    // 共享段落只出现一次
    expect(merged.split('这段两边都有').length - 1).toBe(1);
    expect(merged).toContain('RSS 独有');
    expect(merged).toContain('抓取独有');
  });

  it('只有 RSS 时原样返回', () => {
    expect(mergeArticleContent(undefined, '<p>只有 RSS</p>')).toContain('只有 RSS');
  });

  it('只有抓取全文时原样返回', () => {
    expect(mergeArticleContent('<p>只有全文</p>', undefined)).toContain('只有全文');
  });

  it('两者都空返回空串', () => {
    expect(mergeArticleContent(undefined, undefined)).toBe('');
  });

  it('合并结果里抓取部分在前、RSS 补充在后', () => {
    const merged = mergeArticleContent('<p>AAA</p>', '<p>BBB</p>');
    expect(merged.indexOf('AAA')).toBeLessThan(merged.indexOf('BBB'));
  });
});
