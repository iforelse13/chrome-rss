// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Article } from '@/types';
import { buildArticleDocument, selectArticleContent } from './article-document';

function article(overrides: Partial<Article> = {}): Article {
  return {
    id: 'article-1',
    feedId: 'feed-1',
    title: 'Test',
    link: 'https://example.com/posts/1',
    pubDate: 1,
    guid: 'guid-1',
    isRead: false,
    isStarred: false,
    createdAt: 1,
    ...overrides,
  };
}

describe('selectArticleContent', () => {
  it('has full content and feed content merged instead of picking one', () => {
    const picked = selectArticleContent(
      article({ fullContent: '<p>full</p>', content: '<p>feed</p>', description: 'desc' })
    );
    // 合并是有意的：两者内容常互补，二选一会丢信息
    expect(picked?.source).toBe('fullContent');
    expect(picked?.html).toContain('full');
    expect(picked?.html).toContain('feed');
  });

  it('ignores blank values', () => {
    expect(selectArticleContent(article({ fullContent: ' ', content: '<p>feed</p>' })))
      .toEqual({ source: 'content', html: '<p>feed</p>' });
  });
});

describe('buildArticleDocument', () => {
  it('restores lazy images, resolves URLs and removes unsafe content', async () => {
    const document = await buildArticleDocument(article({
      content: '<script>alert(1)</script><p onclick="alert(1)">Hello world</p><img src="spacer.gif" data-src="/images/real.png"><a href="javascript:alert(1)">bad</a>',
    }));

    expect(document?.canonicalHtml).not.toContain('<script');
    expect(document?.canonicalHtml).not.toContain('onclick');
    expect(document?.canonicalHtml).not.toContain('javascript:');
    expect(document?.canonicalHtml).toContain('https://example.com/images/real.png');
    expect(document?.blocks[0].id).toMatch(/^b-/);
    expect(document?.completeness.restoredImageCount).toBe(1);
  });

  it('produces stable hashes for the same semantic document', async () => {
    const first = await buildArticleDocument(article({ content: '<p>Hello   world</p>' }));
    const second = await buildArticleDocument(article({ content: '<p>Hello world</p>' }));
    expect(first?.contentHash).toBe(second?.contentHash);
    expect(first?.blocks[0].id).toBe(second?.blocks[0].id);
  });

  it('preserves document structure when rendering translations', async () => {
    const document = await buildArticleDocument(article({
      content: '<figure><img src="/image.png"><figcaption>Caption</figcaption></figure><ul><li>First</li></ul><table><tbody><tr><td>Cell</td></tr></tbody></table>',
    }));
    expect(document).not.toBeNull();
    const translations = new Map(document!.blocks.map(block => [block.id, `T:${block.text}`]));
    const { buildTranslatedDocumentHtml } = await import('./article-document');
    const html = buildTranslatedDocumentHtml(document!, translations, 'bilingual');
    expect(html).toContain('<figure>');
    expect(html).toContain('<img');
    expect(html).toContain('<ul>');
    expect(html).toContain('<table>');
    expect(html).toContain('T:First');
    expect(html).toContain('T:Cell');
  });
});

describe('buildArticleDocument 安全性', () => {
  it('输出里不含行内事件处理器（避免 CSP 违规）', async () => {
    const article: Article = {
      id: 'a-csp',
      feedId: 'f1',
      title: '含行内事件的条目',
      link: 'https://example.test/show-1.html',
      description: `<p onclick="evil()">正文一</p><img src="https://example.test/a.jpg" onerror="alert(1)"><p>正文二</p>`,
      pubDate: Date.now(),
      guid: 'g1',
      isRead: false,
      isStarred: false,
      createdAt: Date.now(),
    };

    const doc = await buildArticleDocument(article);
    const html = doc?.canonicalHtml ?? '';

    expect(html).toContain('正文一');
    expect(html).toContain('正文二');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('onclick');
  });

  it('script 标签被移除', async () => {
    const article: Article = {
      id: 'a-script',
      feedId: 'f1',
      title: '含脚本的条目',
      link: 'https://example.test/show-2.html',
      description: `<p>正常正文</p><script>alert(1)</script>`,
      pubDate: Date.now(),
      guid: 'g2',
      isRead: false,
      isStarred: false,
      createdAt: Date.now(),
    };

    const doc = await buildArticleDocument(article);

    expect(doc?.canonicalHtml).toContain('正常正文');
    expect(doc?.canonicalHtml.toLowerCase()).not.toContain('<script');
  });

  it('mailto 链接在两次清洗后仍然保留', async () => {
    const article: Article = {
      id: 'a-mail',
      feedId: 'f1',
      title: '含邮箱的条目',
      link: 'https://example.test/show-3.html',
      description: `<p>反馈：<a href="mailto:hi@test.com">hi@test.com</a></p>`,
      pubDate: Date.now(),
      guid: 'g3',
      isRead: false,
      isStarred: false,
      createdAt: Date.now(),
    };

    const doc = await buildArticleDocument(article);

    expect(doc?.canonicalHtml).toContain('mailto:hi@test.com');
    expect(doc?.canonicalHtml).toContain('hi@test.com');
  });
});
