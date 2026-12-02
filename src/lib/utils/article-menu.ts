import type { Article } from '@/types';

export type ArticleMenuItemId = 'toggleRead' | 'toggleStar' | 'copyLink' | 'openInNewTab';

export interface ArticleMenuItem {
  id: ArticleMenuItemId;
  /** 传给 `t()` 的 i18n key，文案由翻译文件决定 */
  labelKey: string;
  /** 对应的 lucide 图标名，由渲染层映射，保持这里不依赖 React */
  icon: 'read' | 'unread' | 'star' | 'unstar' | 'copy' | 'open';
  disabled?: boolean;
}

type MenuArticle = Pick<Article, 'isRead' | 'isStarred' | 'link'>;

/**
 * 文章右键菜单的菜单项描述。
 *
 * 抽成纯函数是为了让「同一篇文章不同状态下菜单文案不同」这件事可被测试覆盖；
 * 渲染（定位、关闭、剪贴板）留在组件里。
 */
export function buildArticleMenuItems(article: MenuArticle): ArticleMenuItem[] {
  const hasLink = !!article.link?.trim();

  return [
    {
      id: 'toggleRead',
      labelKey: article.isRead ? 'articleList.contextMarkUnread' : 'articleList.contextMarkRead',
      icon: article.isRead ? 'unread' : 'read',
      disabled: false,
    },
    {
      id: 'toggleStar',
      labelKey: article.isStarred ? 'articleList.contextUnstar' : 'articleList.contextStar',
      icon: article.isStarred ? 'unstar' : 'star',
      disabled: false,
    },
    {
      id: 'copyLink',
      labelKey: 'articleList.contextCopyLink',
      icon: 'copy',
      disabled: !hasLink,
    },
    {
      id: 'openInNewTab',
      labelKey: 'articleList.contextOpenInNewTab',
      icon: 'open',
      disabled: !hasLink,
    },
  ];
}
