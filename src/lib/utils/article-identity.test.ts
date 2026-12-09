import { describe, expect, it } from 'vitest';
import {
  getArticleExactKey,
  groupExactDuplicateArticles,
  isExactDuplicate,
  normalizeArticleBody,
  normalizeArticleTitle,
} from './article-identity';

const baseArticle = {
  title: '同一个标题',
  pubDate: 1_700_000_000_000,
  content: '<p>正文内容 <strong>加粗</strong></p>',
  description: '摘要',
};

describe('article identity', () => {
  it('忽略 HTML 标签、实体和空白差异', () => {
    expect(normalizeArticleTitle(' 同一个&amp;标题 ')).toBe('同一个&标题');
    expect(normalizeArticleBody('<p>正文&nbsp;内容</p><p>第二段</p>')).toBe('正文 内容 第二段');
  });

  it('标题、发布时间、正文都相同才算完全相同', () => {
    expect(
      isExactDuplicate(baseArticle, {
        ...baseArticle,
        content: '<p>正文内容 <strong>加粗</strong></p>\n',
      })
    ).toBe(true);
    expect(isExactDuplicate(baseArticle, { ...baseArticle, pubDate: baseArticle.pubDate + 1 })).toBe(false);
    expect(isExactDuplicate(baseArticle, { ...baseArticle, title: '另一个标题' })).toBe(false);
    expect(isExactDuplicate(baseArticle, { ...baseArticle, content: '<p>另一段正文</p>' })).toBe(false);
  });

  it('没有 content 时退回 description 比较', () => {
    expect(
      isExactDuplicate(
        { title: '标题', pubDate: 1, description: '<p>正文</p>' },
        { title: '标题', pubDate: 1, description: '正文' }
      )
    ).toBe(true);
  });

  it('分组保留代表项并记录重复来源', () => {
    const articles = [
      { ...baseArticle, id: 'a', feedId: 'feed-a', isRead: false, isStarred: false, guid: 'a', link: 'a', createdAt: 1 },
      { ...baseArticle, id: 'b', feedId: 'feed-b', isRead: true, isStarred: true, guid: 'b', link: 'b', createdAt: 2 },
      { ...baseArticle, title: '不同标题', id: 'c', feedId: 'feed-a', isRead: false, isStarred: false, guid: 'c', link: 'c', createdAt: 3 },
    ];
    const grouped = groupExactDuplicateArticles(articles);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].duplicateArticleIds).toEqual(['a', 'b']);
    expect(grouped[0].duplicateFeedIds).toEqual(['feed-a', 'feed-b']);
    expect(grouped[0].isRead).toBe(false);
    expect(grouped[0].isStarred).toBe(true);
    expect(getArticleExactKey(articles[0])).toBe(getArticleExactKey(articles[1]));
  });
});
