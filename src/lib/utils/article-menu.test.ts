import { describe, expect, it } from 'vitest';
import { buildArticleMenuItems } from './article-menu';

const withLink = {
  isRead: false,
  isStarred: false,
  link: 'https://example.com/post/1',
};

describe('buildArticleMenuItems', () => {
  it('未读文章给「标为已读」', () => {
    const items = buildArticleMenuItems({ ...withLink, isRead: false });
    const toggleRead = items.find(item => item.id === 'toggleRead');

    expect(toggleRead?.labelKey).toBe('articleList.contextMarkRead');
  });

  it('已读文章给「标为未读」', () => {
    const items = buildArticleMenuItems({ ...withLink, isRead: true });
    const toggleRead = items.find(item => item.id === 'toggleRead');

    expect(toggleRead?.labelKey).toBe('articleList.contextMarkUnread');
  });

  it('未收藏给「收藏」，已收藏给「取消收藏」', () => {
    const plain = buildArticleMenuItems({ ...withLink, isStarred: false });
    const starred = buildArticleMenuItems({ ...withLink, isStarred: true });

    expect(plain.find(item => item.id === 'toggleStar')?.labelKey).toBe(
      'articleList.contextStar'
    );
    expect(starred.find(item => item.id === 'toggleStar')?.labelKey).toBe(
      'articleList.contextUnstar'
    );
  });

  it('两个状态互不干扰，可以同时是已读 + 已收藏', () => {
    const items = buildArticleMenuItems({ ...withLink, isRead: true, isStarred: true });

    expect(items.find(item => item.id === 'toggleRead')?.labelKey).toBe(
      'articleList.contextMarkUnread'
    );
    expect(items.find(item => item.id === 'toggleStar')?.labelKey).toBe(
      'articleList.contextUnstar'
    );
  });

  it('没有链接时复制链接和打开原文不可用', () => {
    const items = buildArticleMenuItems({ ...withLink, link: '' });

    expect(items.find(item => item.id === 'copyLink')?.disabled).toBe(true);
    expect(items.find(item => item.id === 'openInNewTab')?.disabled).toBe(true);
  });

  it('有链接时复制链接和打开原文可用，标读写不受链接影响', () => {
    const items = buildArticleMenuItems(withLink);

    expect(items.find(item => item.id === 'copyLink')?.disabled).toBe(false);
    expect(items.find(item => item.id === 'openInNewTab')?.disabled).toBe(false);
    expect(items.find(item => item.id === 'toggleRead')?.disabled).toBe(false);
    expect(items.find(item => item.id === 'toggleStar')?.disabled).toBe(false);
  });

  it('只有空白字符的链接同样视为不可用', () => {
    const items = buildArticleMenuItems({ ...withLink, link: '   ' });

    expect(items.find(item => item.id === 'copyLink')?.disabled).toBe(true);
    expect(items.find(item => item.id === 'openInNewTab')?.disabled).toBe(true);
  });

  it('菜单项顺序固定，便于形成肌肉记忆', () => {
    const items = buildArticleMenuItems({ ...withLink, isRead: true, isStarred: true });

    expect(items.map(item => item.id)).toEqual([
      'toggleRead',
      'toggleStar',
      'copyLink',
      'openInNewTab',
    ]);
  });
});
