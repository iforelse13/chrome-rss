// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { selectArticleContent } from './article-document';
import type { Article } from '@/types';

function makeArticle(overrides: Partial<Article>): Article {
  return {
    id: 'a', feedId: 'f', title: 't', link: 'https://e.test/a',
    pubDate: Date.now(), guid: 'g', isRead: false, isStarred: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('selectArticleContent 内容选取', () => {
  it('RSS 原文丰富时，抓取内容不会被丢弃而是合并', () => {
    const richRss = '<p>' + '正文内容。'.repeat(80) + '</p><img src="https://e.test/a.jpg">';
    const poorFull = '<p>很短的一段。</p>';

    const picked = selectArticleContent(
      makeArticle({ description: richRss, fullContent: poorFull })
    );

    // 两者都保留：RSS 的长正文与抓取的短段落各自都有价值
    expect(picked?.html).toContain('正文内容');
    expect(picked?.html).toContain('很短的一段');
    expect(picked?.html).toContain('a.jpg');
  });

  it('抓取的全文明显更丰富时，优先使用全文', () => {
    const poorRss = '<p>摘要</p>';
    const richFull = '<p>' + '完整正文。'.repeat(100) + '</p><img src="https://e.test/b.jpg">';

    const picked = selectArticleContent(
      makeArticle({ description: poorRss, fullContent: richFull })
    );

    expect(picked?.source).toBe('fullContent');
  });

  it('只有 description 时用它', () => {
    const picked = selectArticleContent(makeArticle({ description: '<p>只有摘要</p>' }));
    expect(picked?.source).toBe('description');
  });

  it('只有 fullContent 时用它', () => {
    const picked = selectArticleContent(makeArticle({ fullContent: '<p>只有全文</p>' }));
    expect(picked?.source).toBe('fullContent');
  });

  it('content 与 description 同等丰富时取 content（顺序靠前）', () => {
    const picked = selectArticleContent(
      makeArticle({ content: '<p>content</p>', description: '<p>description</p>' })
    );
    expect(picked?.source).toBe('content');
  });

  it('没有抓取内容时，content 与 description 仍按单一来源选取', () => {
    const picked = selectArticleContent(
      makeArticle({
        content: '<p>短</p>',
        description: '<p>' + '完整描述。'.repeat(50) + '</p>',
      })
    );
    // content 非空即取 content（二者通常是同一份内容的两种写法）
    expect(picked?.source).toBe('content');
  });

  it('全空返回 null', () => {
    expect(selectArticleContent(makeArticle({}))).toBeNull();
  });
});
