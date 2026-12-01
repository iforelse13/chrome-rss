// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { selectArticleContent } from './article-document';
import type { Article } from '@/types';

/**
 * 【实验分支 fork/main-dev-test1】
 * 本分支不读取 fullContent，只渲染 RSS 自带内容。
 * 这些用例锁定该实验行为。
 */

function makeArticle(overrides: Partial<Article>): Article {
  return {
    id: 'a', feedId: 'f', title: 't', link: 'https://e.test/a',
    pubDate: Date.now(), guid: 'g', isRead: false, isStarred: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('selectArticleContent（实验分支：仅用 RSS）', () => {
  it('即使存在 fullContent 也不读取它', () => {
    const rss = '<p>RSS 正文</p>';
    const full = '<p>' + '抓取全文。'.repeat(100) + '</p>';

    const picked = selectArticleContent(
      makeArticle({ description: rss, fullContent: full })
    );

    expect(picked?.source).toBe('description');
    expect(picked?.html).toBe(rss);
  });

  it('content 优先于 description', () => {
    const picked = selectArticleContent(
      makeArticle({ content: '<p>content</p>', description: '<p>description</p>' })
    );
    expect(picked?.source).toBe('content');
  });

  it('只有 description 时用它', () => {
    const picked = selectArticleContent(makeArticle({ description: '<p>摘要</p>' }));
    expect(picked?.source).toBe('description');
  });

  it('只有 fullContent、RSS 侧为空时返回 null（不抓取也不回退全文）', () => {
    const picked = selectArticleContent(makeArticle({ fullContent: '<p>只有全文</p>' }));
    expect(picked).toBeNull();
  });

  it('全空返回 null', () => {
    expect(selectArticleContent(makeArticle({}))).toBeNull();
  });
});
