import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Check, Copy, ExternalLink, MailCheck, MailOpen, Star } from 'lucide-react';
import type { Article } from '@/types';
import { cn } from '@/lib/utils';
import { buildArticleMenuItems } from '@/lib/utils/article-menu';
import { copyText } from '@/lib/chrome/torrent';

type ContextMenuArticle = Pick<Article, 'isRead' | 'isStarred' | 'link'>;

interface ArticleContextMenuProps {
  article: ContextMenuArticle;
  /** 鼠标在视口中的坐标 */
  position: { x: number; y: number };
  onClose: () => void;
  onToggleRead: () => void;
  onToggleStar: () => void;
}

const MENU_WIDTH = 200;
const VIEWPORT_MARGIN = 8;

/**
 * 文章列表的右键菜单。
 *
 * 用 `position: fixed` + 鼠标坐标自己绘制，而不是套 Radix DropdownMenu：
 * 列表跑在 react-virtuoso 虚拟滚动里，Radix 需要一个真实的 DOM 锚点，
 * 而条目会随滚动被回收/错位；fixed 坐标菜单不依赖滚动容器，
 * 也顺手避免了菜单点击经 React 事件树冒泡回条目的 onClick（那会选中并标已读）。
 *
 * 菜单挂在 body 的 portal 里，条目被虚拟列表卸载时菜单也不会跟着消失。
 * 调用方按「每次打开挂载一次」使用它（`position` 变化即重挂载），
 * 因此关闭时的卸载天然清掉剪贴板提示等临时状态。
 */
export const ArticleContextMenu: React.FC<ArticleContextMenuProps> = ({
  article,
  position,
  onClose,
  onToggleRead,
  onToggleStar,
}) => {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState(position);
  const [copied, setCopied] = useState(false);

  const items = buildArticleMenuItems(article);

  // 先按鼠标位置渲染，绘制前用实际尺寸把菜单夹回视口内，避免贴边被裁掉。
  // position 变化（在另一条上右键）时同样要重新定位。
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;

    const rect = menu.getBoundingClientRect();
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);

    const x = Math.min(Math.max(position.x, VIEWPORT_MARGIN), maxX);
    const y = Math.min(Math.max(position.y, VIEWPORT_MARGIN), maxY);
    setCoords(prev => (prev.x === x && prev.y === y ? prev : { x, y }));
    menu.focus({ preventScroll: true });
  }, [position]);

  // 换一条文章（position 变化）时，把「已复制」的临时提示清掉
  useEffect(() => {
    setCopied(false);
  }, [position]);

  useEffect(() => {
    const closeIfOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    // 捕获阶段监听：外部任何一次按下、右键或列表滚动都先关掉菜单
    document.addEventListener('mousedown', closeIfOutside, true);
    document.addEventListener('contextmenu', closeIfOutside, true);
    document.addEventListener('scroll', onClose, true);
    document.addEventListener('keydown', closeOnEscape);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);

    return () => {
      document.removeEventListener('mousedown', closeIfOutside, true);
      document.removeEventListener('contextmenu', closeIfOutside, true);
      document.removeEventListener('scroll', onClose, true);
      document.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const handleCopyLink = useCallback(async () => {
    const ok = await copyText(article.link);
    if (!ok) {
      onClose();
      return;
    }
    // 成功时先亮一下「已复制」，再收起菜单
    setCopied(true);
    window.setTimeout(onClose, 600);
  }, [article.link, onClose]);

  const runItem = (id: string) => {
    switch (id) {
      case 'toggleRead':
        onClose();
        onToggleRead();
        break;
      case 'toggleStar':
        onClose();
        onToggleStar();
        break;
      case 'copyLink':
        void handleCopyLink();
        break;
      case 'openInNewTab':
        onClose();
        window.open(article.link, '_blank', 'noopener,noreferrer');
        break;
      default:
        onClose();
        break;
    }
  };

  const renderIcon = (icon: string) => {
    switch (icon) {
      case 'read':
        // 「标为已读」= 已处理完的邮件
        return <MailCheck className="h-4 w-4 flex-shrink-0" />;
      case 'unread':
        // 「标为未读」= 重新打开信封
        return <MailOpen className="h-4 w-4 flex-shrink-0" />;
      case 'star':
      case 'unstar':
        return (
          <Star
            className={cn(
              'h-4 w-4 flex-shrink-0',
              icon === 'unstar' && 'fill-yellow-500 text-yellow-500'
            )}
          />
        );
      case 'copy':
        return copied ? (
          <Check className="h-4 w-4 flex-shrink-0 text-green-600 dark:text-green-400" />
        ) : (
          <Copy className="h-4 w-4 flex-shrink-0" />
        );
      case 'open':
        return <ExternalLink className="h-4 w-4 flex-shrink-0" />;
      default:
        return null;
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      aria-label={t('articleList.contextMenu')}
      style={{ left: coords.x, top: coords.y, width: MENU_WIDTH }}
      // 菜单自身的任何交互都不应该传回条目（条目 onClick 会选中并标已读）
      onClick={event => event.stopPropagation()}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="fixed z-50 rounded-md border border-hairline bg-surface-elevated p-1 shadow-lg outline-none"
    >
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={event => {
            event.stopPropagation();
            if (!item.disabled) runItem(item.id);
          }}
          className={cn(
            'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm outline-none',
            'text-ink-primary hover:bg-surface-hover',
            'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent dark:disabled:hover:bg-transparent'
          )}
        >
          {renderIcon(item.icon)}
          <span className="flex-1 truncate">
            {item.id === 'copyLink' && copied
              ? t('articleList.contextCopied')
              : t(item.labelKey)}
          </span>
        </button>
      ))}
    </div>,
    document.body
  );
};
