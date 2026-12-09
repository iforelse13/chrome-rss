import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Rss, Star, Pin, Trash2, Folder, ChevronRight, ChevronDown, Plus, FolderPlus, Newspaper, Pencil, Filter, Mail, RefreshCw, Palette, CheckCheck, MailOpen, History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { Button } from '@/components/ui/Button';
import { useAppStore } from '@/store';
import { cn } from '@/lib/utils';
import type { Article, Feed, Folder as FolderType } from '@/types';
import {
  updateFeedSortOrders,
  db,
  deleteFeed,
  getArticlesByFeed,
  getArticlesByFeedIds,
  getFeedsByFolderTree,
  bulkUpdateArticlesReadStatus,
  recalcAllFeedUnreadCounts,
  toggleFeedPin,
  getUniqueUnreadCount,
} from '@/lib/storage/db';
import { sortFeedsByPinned } from '@/lib/utils/feed-sort';
import { buildFolderTree, type FolderTreeNode } from '@/lib/utils/folder-tree';
import { emitArticleUpdated, subscribeArticleUpdated } from '@/lib/events/articles';
import { showProgressToast, showToast } from '@/lib/chrome/download-toast';
import { AddFolderDialog } from '@/components/feed/AddFolderDialog';
import { AddFeedDialog } from '@/components/feed/AddFeedDialog';
import { FolderRenameDialog } from '@/components/feed/FolderRenameDialog';
import { EditFeedDialog } from '@/components/feed/EditFeedDialog';
import { MoveFeedsDialog } from '@/components/feed/MoveFeedsDialog';
import { FeedUpdateOverviewDialog } from '@/components/feed/FeedUpdateOverviewDialog';
import { ColorPickerDialog } from '@/components/feed/ColorPickerDialog';
import { FilterList } from '@/components/filter/FilterList';
import { readableTextColor } from '@/lib/utils/color';
import { getLatestArticleTimes } from '@/lib/storage/db';
import { formatFeedUpdateAge } from '@/lib/utils/feed-update';

type DragPayload =
  | { type: 'feed'; id: string; feedIds?: string[] }
  | { type: 'folder'; id: string };
type SelectableItem = { key: string; feedIds: string[]; folderId?: string };

/** 文件夹层级底色：父级最深，子级逐层变浅（最多三档，再深复用最后一档） */
const FOLDER_DEPTH_TINTS = [
  { bg: 'bg-gray-400/60 dark:bg-gray-600/80', hover: 'hover:bg-gray-400/80 dark:hover:bg-gray-600' },
  { bg: 'bg-gray-300/80 dark:bg-gray-700/80', hover: 'hover:bg-gray-300 dark:hover:bg-gray-700' },
  { bg: 'bg-gray-200 dark:bg-gray-800/70', hover: 'hover:bg-gray-300/80 dark:hover:bg-gray-700' },
] as const;

/** 文件夹每深一层相对父级的缩进量；也是树状引导线分支的长度基准 */
const FOLDER_INDENT = 20;

function CountBadge({
  count,
  tone = 'primary',
  square = false,
  compact = false,
  circle = false,
  large = false,
}: {
  count: number;
  tone?: 'primary' | 'starred';
  square?: boolean;
  compact?: boolean;
  circle?: boolean;
  large?: boolean;
}) {
  if (count <= 0) return null;

  return (
    <span
      className={cn(
        'flex-shrink-0 inline-flex items-center justify-center font-medium leading-none',
        circle
          ? compact
            ? 'h-[22px] w-[22px] rounded-full text-[11px]'
            : 'h-6 w-6 rounded-full text-[12px]'
          : square
            ? compact
              ? 'h-5 w-5 rounded text-[11px]'
              : 'h-6 w-6 rounded text-[12px]'
            : large
              ? 'h-6 min-w-[28px] rounded px-2 text-[12px]'
              : 'min-w-[22px] rounded px-1.5 text-[11px]',
        tone === 'primary'
          ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-200'
          : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-200'
      )}
    >
      {count}
    </span>
  );
}

/**
 * 订阅源图标。
 *
 * favicon 是后台用 HEAD 探测后拼出来的地址，可能 404、被防盗链拦掉或
 * 本身不是图片；此时必须回退成 RSS 图标，否则那一行会留下空白，
 * 文字也会顶到本该放图标的位置。
 */
function FeedIcon({ feed }: { feed: Feed }) {
  const [failed, setFailed] = useState(false);

  // 换成别的订阅源（同一个组件复用）时要重置失败状态
  useEffect(() => {
    setFailed(false);
  }, [feed.favicon]);

  if (!feed.favicon || failed) {
    return <Rss className="w-4 h-4 flex-shrink-0" />;
  }

  return (
    <img
      src={feed.favicon}
      alt=""
      className="w-4 h-4 flex-shrink-0"
      onError={() => setFailed(true)}
    />
  );
}

function UnreadActionBadge({
  count,
  center,
  onMarkAllRead,
  onMarkAllUnread,
}: {
  count: number;
  center: boolean;
  onMarkAllRead: () => Promise<(() => Promise<void>) | undefined>;
  onMarkAllUnread: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [undo, setUndo] = useState<(() => Promise<void>) | undefined>();
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const handleMarkRead = () => run(async () => {
    const undoAction = await onMarkAllRead();
    if (!undoAction) return;
    setUndo(() => undoAction);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setUndo(undefined);
      timerRef.current = null;
    }, 3000);
  });

  const handleUndo = () => run(async () => {
    const action = undo;
    setUndo(undefined);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    if (action) await action();
  });

  return (
    <div
      className={cn(
        'group/unread relative flex h-6 flex-shrink-0 items-center justify-center',
        center ? 'w-11' : 'w-6'
      )}
    >
      {undo ? (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            void handleUndo();
          }}
          className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-primary-700 shadow-sm ring-1 ring-primary-200 hover:bg-primary-100 dark:bg-gray-900/90 dark:text-primary-300 dark:ring-primary-800 dark:hover:bg-primary-900/30"
          title={t('sidebar.undo')}
        >
          {t('sidebar.undo')}
        </button>
      ) : count > 0 ? (
        <>
          <span className="group-hover/unread:hidden">
            <CountBadge count={count} circle compact />
          </span>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              void handleMarkRead();
            }}
            disabled={busy}
            className="absolute inset-0 flex items-center justify-center rounded-full opacity-0 transition-opacity group-hover/unread:opacity-100 pointer-events-none group-hover/unread:pointer-events-auto"
            title={t('sidebar.markAllRead')}
            aria-label={t('sidebar.markAllRead')}
          >
            <CheckCheck className="h-4 w-4 text-primary-600" />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            void run(onMarkAllUnread);
          }}
          disabled={busy}
          className="absolute inset-0 flex items-center justify-center rounded-full opacity-0 transition-opacity pointer-events-none group-hover/unread:pointer-events-auto group-hover/unread:opacity-100"
          title={t('sidebar.markAllUnread')}
          aria-label={t('sidebar.markAllUnread')}
        >
          <MailOpen className="h-4 w-4 text-gray-500" />
        </button>
      )}
    </div>
  );
}

export const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const {
    feeds,
    folders,
    filters,
    settings,
    uiState,
    setUIState,
    loadFeeds,
    loadFolders,
    loadFilters,
    updateFolder,
    deleteFolder,
    moveFeedToFolder,
    addFilter,
    updateFilter,
    removeFilter,
  } = useAppStore();
  const centerUnreadBadges = settings?.centerUnreadBadges === true;
  const wrapUnreadBadge = (
    badge: React.ReactNode,
    defaultWrapperClass?: string
  ) => {
    if (centerUnreadBadges) {
      return <span className="flex w-11 flex-shrink-0 justify-center">{badge}</span>;
    }
    return defaultWrapperClass ? (
      <span className={defaultWrapperClass}>{badge}</span>
    ) : (
      badge
    );
  };
  const [orderedFolders, setOrderedFolders] = useState<FolderType[]>(folders);
  const [orderedFeedsByFolder, setOrderedFeedsByFolder] = useState<Map<string | 'root', Feed[]>>(
    new Map()
  );
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<{ type: 'folder' | 'root'; id?: string } | null>(
    null
  );
  const [starredCount, setStarredCount] = useState<number>(0);
  const [showAddFolder, setShowAddFolder] = useState(false);
  // 右键「新建子文件夹」时预选的父级
  const [addSubfolderParent, setAddSubfolderParent] = useState<string | undefined>(undefined);
  const [showAddFeed, setShowAddFeed] = useState(false);
  const [renameFolder, setRenameFolder] = useState<FolderType | null>(null);
  const [editingFeed, setEditingFeed] = useState<Feed | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showUpdateOverview, setShowUpdateOverview] = useState(false);
  const [selectedFeedIds, setSelectedFeedIds] = useState<Set<string>>(() => new Set());
  const [selectedFolderIds, setSelectedFolderIds] = useState<Set<string>>(() => new Set());
  const [showMoveFeeds, setShowMoveFeeds] = useState(false);
  const [colorTarget, setColorTarget] = useState<{
    feedIds?: string[];
    folderIds?: string[];
    title: string;
    value?: string;
    textValue?: string;
  } | null>(null);
  const lastSelectionKeyRef = useRef<string | null>(null);
  const suppressClickRef = useRef(false);
  const droppedRef = useRef(false);

  const rootFeeds = useMemo(
    () => sortFeedsByPinned(feeds.filter(f => !f.folderId)),
    [feeds]
  );
  const feedUnreadById = useMemo(
    () => new Map(feeds.map(feed => [feed.id, feed.unreadCount || 0])),
    [feeds]
  );

  // 悬停提示用的「最近更新时间」：按需加载，并跟随订阅源列表变化刷新
  const [latestTimes, setLatestTimes] = useState<Map<string, number>>(new Map());
  const feedFetchTimesKey = useMemo(
    () => feeds.map(feed => `${feed.id}:${feed.lastFetchTime}`).join('|'),
    [feeds]
  );
  useEffect(() => {
    if (!settings?.showFeedUpdateTime) return;
    let cancelled = false;
    getLatestArticleTimes()
      .then(map => {
        if (!cancelled) setLatestTimes(map);
      })
      .catch(error => console.error('Failed to load latest article times:', error));
    return () => {
      cancelled = true;
    };
  }, [settings?.showFeedUpdateTime, feedFetchTimesKey]);

  // 侧栏按 parentId 组织成树，支持多层嵌套
  const folderTree = useMemo(() => buildFolderTree(orderedFolders), [orderedFolders]);

  const feedsByFolderId = useMemo(() => {
    const map = new Map<string, Feed[]>();
    for (const feed of feeds) {
      if (feed.folderId) {
        const list = map.get(feed.folderId) || [];
        list.push(feed);
        map.set(feed.folderId, list);
      }
    }
    for (const [folderId, list] of map) {
      map.set(folderId, sortFeedsByPinned(list));
    }
    return map;
  }, [feeds]);

  // 每个文件夹包含的全部订阅源（含子文件夹）；选中文件夹等于选中这些源
  const folderFeedIds = useMemo(() => {
    const result = new Map<string, string[]>();
    const visit = (node: FolderTreeNode): string[] => {
      const ids = (orderedFeedsByFolder.get(node.folder.id) ?? []).map(feed => feed.id);
      for (const child of node.children) ids.push(...visit(child));
      result.set(node.folder.id, ids);
      return ids;
    };
    for (const node of folderTree) visit(node);
    return result;
  }, [folderTree, orderedFeedsByFolder]);

  // 当前展开状态下侧栏的可见选择单元（文件夹行 + 订阅源行），Shift 连选按这个顺序取区间
  const selectableItems = useMemo(() => {
    const items: SelectableItem[] = [];
    const walk = (nodes: FolderTreeNode[]) => {
      for (const node of nodes) {
        items.push({
          key: `folder:${node.folder.id}`,
          feedIds: folderFeedIds.get(node.folder.id) ?? [],
          folderId: node.folder.id,
        });
        if (node.folder.isExpanded ?? true) {
          walk(node.children);
          for (const feed of orderedFeedsByFolder.get(node.folder.id) ?? []) {
            items.push({ key: `feed:${feed.id}`, feedIds: [feed.id] });
          }
        }
      }
    };
    walk(folderTree);
    for (const feed of rootFeeds) items.push({ key: `feed:${feed.id}`, feedIds: [feed.id] });
    return items;
  }, [folderTree, folderFeedIds, orderedFeedsByFolder, rootFeeds]);

  useEffect(() => {
    setOrderedFolders(folders);
  }, [folders]);

  useEffect(() => {
    const next = new Map<string | 'root', Feed[]>();
    next.set('root', rootFeeds);
    for (const [folderId, list] of feedsByFolderId) {
      next.set(folderId, list);
    }
    setOrderedFeedsByFolder(next);
  }, [rootFeeds, feedsByFolderId]);

  useEffect(() => {
    let isMounted = true;
    const fetchCount = async () => {
      try {
        const count = await db.articles.filter(article => article.isStarred === true).count();
        if (isMounted) setStarredCount(count);
      } catch (error) {
        console.error('Failed to count starred articles:', error);
      }
    };
    fetchCount();
    const unsubscribe = subscribeArticleUpdated(detail => {
      if (typeof detail.updates.isStarred === 'boolean') fetchCount();
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // 「我的未读」按完全相同的文章去重后统计；每个订阅源自己的角标仍按
  // 各自的未读文章数统计，两者含义不同。
  const [uniqueUnreadCount, setUniqueUnreadCount] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    getUniqueUnreadCount()
      .then(count => {
        if (!cancelled) setUniqueUnreadCount(count);
      })
      .catch(error => console.error('Failed to count unique unread articles:', error));
    return () => {
      cancelled = true;
    };
  }, [feeds]);

  const totalUnread = useMemo(
    () =>
      uniqueUnreadCount ??
      feeds.reduce((sum, feed) => sum + (feed.unreadCount || 0), 0),
    [feeds, uniqueUnreadCount]
  );

  const isAllItemsSelected =
    uiState.filterBy === 'all' && !uiState.selectedFeedId && !uiState.selectedFolderId;

  const isUnreadSelected =
    uiState.filterBy === 'unread' && !uiState.selectedFeedId && !uiState.selectedFolderId;
  const isStarredSelected =
    uiState.filterBy === 'starred' && !uiState.selectedFeedId && !uiState.selectedFolderId;
  const isDigestSelected = uiState.specialView === 'digest';

  const handleFeedClick = (feedId: string) => {
    setUIState({
      selectedFeedId: feedId,
      selectedFolderId: undefined,
      selectedArticleId: undefined,
      specialView: undefined,
      filterBy: 'all',
    });
  };

  const handleFolderClick = (folderId: string) => {
    setUIState({
      selectedFolderId: folderId,
      selectedFeedId: undefined,
      selectedArticleId: undefined,
      specialView: undefined,
      filterBy: 'all',
    });
  };

  const handleToggleFolderExpand = async (folder: FolderType) => {
    await updateFolder(folder.id, { isExpanded: !folder.isExpanded });
  };

  const handleAllItemsClick = () => {
    setUIState({
      selectedFeedId: undefined,
      selectedFolderId: undefined,
      selectedArticleId: undefined,
      filterBy: 'all',
      specialView: undefined,
    });
  };

  const handleUnreadClick = () => {
    setUIState({
      selectedFeedId: undefined,
      selectedFolderId: undefined,
      selectedArticleId: undefined,
      filterBy: 'unread',
      specialView: undefined,
    });
  };

  const handleStarredClick = () => {
    setUIState({
      selectedFeedId: undefined,
      selectedFolderId: undefined,
      selectedArticleId: undefined,
      filterBy: 'starred',
      specialView: undefined,
    });
  };

  const handleDigestClick = () => {
    setUIState({
      selectedFeedId: undefined,
      selectedFolderId: undefined,
      selectedArticleId: undefined,
      filterBy: 'all' as any,
      specialView: 'digest',
    });
  };

  const clearFeedSelection = () => {
    setSelectedFeedIds(new Set());
    setSelectedFolderIds(new Set());
    lastSelectionKeyRef.current = null;
  };

  const applySelectionClick = (
    event: React.MouseEvent,
    key: string,
    feedIds: string[],
    folderIds: string[] = []
  ) => {
    const isToggle = event.ctrlKey || event.metaKey;
    const isRange = event.shiftKey;
    const anchor = lastSelectionKeyRef.current;
    const anchorItem = anchor ? selectableItems.find(item => item.key === anchor) : undefined;

    let rangeItems: SelectableItem[] | null = null;
    if (isRange && anchorItem) {
      const anchorIndex = selectableItems.findIndex(item => item.key === anchor);
      const currentIndex = selectableItems.findIndex(item => item.key === key);
      if (anchorIndex >= 0 && currentIndex >= 0) {
        const [start, end] = anchorIndex < currentIndex
          ? [anchorIndex, currentIndex]
          : [currentIndex, anchorIndex];
        rangeItems = selectableItems.slice(start, end + 1);
      }
    }

    setSelectedFeedIds(prev => {
      const next = new Set(prev);
      if (rangeItems) {
        if (!isToggle) next.clear();
        rangeItems.forEach(item => item.feedIds.forEach(id => next.add(id)));
        return next;
      }

      // 首次普通点击只负责定位锚点，不会进入多选；下一次 Ctrl 点击时
      // 把锚点本身也算进来，符合资源管理器的选择直觉。
      if (isToggle && prev.size === 0 && anchor && anchor !== key && anchorItem) {
        anchorItem?.feedIds.forEach(id => next.add(id));
      }

      const allSelected = feedIds.length > 0 && feedIds.every(id => next.has(id));
      if (allSelected) feedIds.forEach(id => next.delete(id));
      else feedIds.forEach(id => next.add(id));
      return next;
    });

    setSelectedFolderIds(prev => {
      const next = new Set(prev);
      if (rangeItems) {
        if (!isToggle) next.clear();
        rangeItems.forEach(item => {
          if (item.folderId) next.add(item.folderId);
        });
        return next;
      }

      if (isToggle && prev.size === 0 && anchor && anchor !== key && anchorItem?.folderId) {
        next.add(anchorItem.folderId);
      }
      if (folderIds.length > 0) {
        const allSelected = folderIds.every(id => next.has(id));
        if (allSelected) folderIds.forEach(id => next.delete(id));
        else folderIds.forEach(id => next.add(id));
      }
      return next;
    });

    lastSelectionKeyRef.current = key;
  };

  const handleFeedClickWithSelection = (event: React.MouseEvent, feedId: string) => {
    const key = `feed:${feedId}`;
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
      clearFeedSelection();
      lastSelectionKeyRef.current = key;
      handleFeedClick(feedId);
      return;
    }
    applySelectionClick(event, key, [feedId]);
  };

  const handleFolderClickWithSelection = (
    event: React.MouseEvent,
    folderId: string,
    feedIds: string[]
  ) => {
    const key = `folder:${folderId}`;
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
      clearFeedSelection();
      lastSelectionKeyRef.current = key;
      handleFolderClick(folderId);
      return;
    }
    applySelectionClick(event, key, feedIds, [folderId]);
  };

  const openFeedColor = (feed: Feed) => {
    setColorTarget({
      feedIds: [feed.id],
      title: t('sidebar.setColorForFeed', { name: feed.title }),
      value: feed.color,
      textValue: feed.textColor,
    });
  };

  const openFolderColor = (folder: FolderType) => {
    setColorTarget({
      folderIds: [folder.id],
      title: t('sidebar.setColorForFolder', { name: folder.name }),
      value: folder.color,
      textValue: folder.textColor,
    });
  };

  const openSelectionColor = () => {
    setColorTarget({
      feedIds: Array.from(selectedFeedIds),
      folderIds: Array.from(selectedFolderIds),
      title: t('sidebar.setColorForSelection', {
        count: selectedFeedIds.size + selectedFolderIds.size,
      }),
    });
  };

  const applyColor = async (color?: string, textColor?: string) => {
    if (!colorTarget) return;
    for (const feedId of colorTarget.feedIds ?? []) {
      await db.feeds.update(feedId, { color, textColor, updatedAt: Date.now() });
    }
    for (const folderId of colorTarget.folderIds ?? []) {
      await db.folders.update(folderId, { color, textColor, updatedAt: Date.now() });
    }
    setColorTarget(null);
    await loadFeeds();
    await loadFolders();
  };

  const handleRefreshSelected = () => {
    if (selectedFeedIds.size === 0) return;
    const dismissProgress = showProgressToast(
      t('toolbar.refreshProgress', { current: 0, total: selectedFeedIds.size })
    );
    chrome.runtime?.sendMessage(
      { type: 'UPDATE_FEEDS', feedIds: Array.from(selectedFeedIds) },
      (response?: { success?: boolean; error?: string; failedTitles?: string[] }) => {
        dismissProgress();
        if (chrome.runtime.lastError) {
          console.error('Failed to refresh selected feeds:', chrome.runtime.lastError.message);
          showToast(t('toolbar.refreshFailed'));
          return;
        }
        if (response && !response.success) {
          console.error('Failed to refresh selected feeds:', response.error);
          showToast(t('toolbar.refreshFailed'));
          return;
        }
        if (response?.failedTitles?.length) {
          showToast(`${t('toolbar.refreshFailed')}：${response.failedTitles.join('、')}`);
        } else {
          showToast(t('toolbar.refreshCompleted'));
        }
        loadFeeds();
      }
    );
  };

  const handleDeleteSelected = async () => {
    if (selectedFeedIds.size === 0) return;
    if (!confirm(t('sidebar.confirmDeleteFeeds', { count: selectedFeedIds.size }))) return;

    for (const feedId of Array.from(selectedFeedIds)) {
      await deleteFeed(feedId);
    }
    clearFeedSelection();
    await loadFeeds();
  };

  const setArticlesReadState = async (
    articles: Article[],
    isRead: boolean
  ): Promise<(() => Promise<void>) | undefined> => {
    const changed = articles.filter(article => article.isRead !== isRead);
    if (changed.length === 0) return undefined;

    const timestamp = Date.now();
    await bulkUpdateArticlesReadStatus(changed, isRead);
    changed.forEach(article => {
      emitArticleUpdated(
        article.id,
        { isRead, readAt: isRead ? timestamp : undefined },
        { isRead: article.isRead }
      );
    });
    await loadFeeds();

    return async () => {
      const previousReadState = !isRead;
      await bulkUpdateArticlesReadStatus(changed, previousReadState);
      changed.forEach(article => {
        emitArticleUpdated(
          article.id,
          { isRead: previousReadState, readAt: previousReadState ? Date.now() : undefined },
          { isRead }
        );
      });
      await loadFeeds();
    };
  };

  const markFeedAllRead = async (feedId: string, isRead: boolean) => {
    const articles = await getArticlesByFeed(feedId);
    return setArticlesReadState(articles, isRead);
  };

  const markFolderAllRead = async (folderId: string, isRead: boolean) => {
    const folderFeeds = await getFeedsByFolderTree(folderId);
    const articles = await getArticlesByFeedIds(folderFeeds.map(feed => feed.id));
    return setArticlesReadState(articles, isRead);
  };

  const handleRefreshFeed = (feedId: string, feedTitle: string) => {
    const dismissProgress = showProgressToast(
      t('toolbar.refreshProgress', { current: 0, total: 1 })
    );
    chrome.runtime?.sendMessage(
      { type: 'UPDATE_FEED', feedId },
      (response?: { success?: boolean; error?: string }) => {
        dismissProgress();
        if (chrome.runtime.lastError) {
          console.error('Failed to refresh feed:', chrome.runtime.lastError.message);
          showToast(t('toolbar.refreshFailed'));
          return;
        }
        if (response && !response.success) {
          console.error('Failed to refresh feed:', response.error);
          showToast(t('toolbar.refreshFailedFeed', { title: feedTitle }));
          return;
        }
        showToast(t('toolbar.refreshCompleted'));
        loadFeeds();
      }
    );
  };

  const handleRefreshFolder = (folderId: string, folderName: string, totalFeeds: number) => {
    const dismissProgress = showProgressToast(
      t('toolbar.refreshProgress', { current: 0, total: totalFeeds })
    );
    chrome.runtime?.sendMessage(
      { type: 'UPDATE_FOLDER_FEEDS', folderId },
      (response?: {
        success?: boolean;
        error?: string;
        updated?: number;
        failed?: number;
        failedTitles?: string[];
      }) => {
        dismissProgress();
        if (chrome.runtime.lastError) {
          console.error('Failed to refresh folder feeds:', chrome.runtime.lastError.message);
          showToast(t('toolbar.refreshFailed'));
          return;
        }
        if (response && !response.success) {
          console.error('Failed to refresh folder feeds:', response.error);
          showToast(t('toolbar.refreshFailedFeed', { title: folderName }));
          return;
        }
        if (response?.failedTitles?.length) {
          showToast(`${t('toolbar.refreshFailed')}：${response.failedTitles.join('、')}`);
        } else {
          showToast(t('toolbar.refreshCompleted'));
        }
        loadFeeds();
      }
    );
  };

  const handleDragStart = (e: React.DragEvent, payload: DragPayload) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', payload.id);
    setDragging(payload);
  };

  const handleFeedDragStart = (e: React.DragEvent, feedId: string) => {
    const feedIds = selectedFeedIds.has(feedId)
      ? Array.from(selectedFeedIds)
      : [feedId];
    handleDragStart(e, { type: 'feed', id: feedId, feedIds });
  };

  const handleDragOver = (e: React.DragEvent, target: { type: 'folder' | 'root' | 'feed'; id?: string }) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) return;

    if (dragging.type === 'folder') {
      if (target.type === 'folder' && target.id) {
        setDropTarget({ type: 'folder', id: target.id });
      } else if (target.type === 'root') {
        setDropTarget({ type: 'root' });
      }
      return;
    }

    // Dragging feed
    if (dragging.feedIds && dragging.feedIds.length > 1) {
      if (target.type === 'folder' && target.id) {
        setDropTarget({ type: 'folder', id: target.id });
      } else if (target.type === 'root') {
        setDropTarget({ type: 'root' });
      } else {
        setDropTarget(null);
      }
      return;
    }
    if (target.type === 'folder' && target.id) {
      setDropTarget({ type: 'folder', id: target.id });
    } else if (target.type === 'root') {
      setDropTarget({ type: 'root' });
    } else if (target.type === 'feed' && target.id && dragging.id !== target.id) {
      setDropTarget(null);
      // Reorder within same level
      const sourceFeed = feeds.find(f => f.id === dragging.id);
      const targetFeed = feeds.find(f => f.id === target.id);
      if (!sourceFeed || !targetFeed) return;
      const sameFolder =
        (sourceFeed.folderId ?? 'root') === (targetFeed.folderId ?? 'root');
      if (sameFolder) {
        const list = orderedFeedsByFolder.get(sourceFeed.folderId ?? 'root') ?? [];
        const srcIdx = list.findIndex(f => f.id === dragging.id);
        const tgtIdx = list.findIndex(f => f.id === target.id);
        if (srcIdx === -1 || tgtIdx === -1) return;
        const next = [...list];
        const [moved] = next.splice(srcIdx, 1);
        next.splice(tgtIdx, 0, moved);
        const key = sourceFeed.folderId ?? 'root';
        setOrderedFeedsByFolder(prev => new Map(prev).set(key, next));
      }
    }
  };

  const handleDragLeave = () => {
    setDropTarget(null);
  };

  /** 投放区内部的 dragleave：只在真正离开该区域时清空高亮 */
  const handleZoneDragLeave = (e: React.DragEvent) => {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setDropTarget(null);
  };

  const handleDrop = async (e: React.DragEvent, target: { type: 'folder' | 'root'; id?: string }) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTarget(null);
    droppedRef.current = true;

    let payload: DragPayload | null = null;
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (raw) payload = JSON.parse(raw) as DragPayload;
    } catch {
      const id = e.dataTransfer.getData('text/plain');
      if (id) payload = { type: 'feed', id };
    }

    if (!payload) {
      setDragging(null);
      return;
    }

    if (payload.type === 'feed') {
      const feedIds = payload.feedIds?.length ? payload.feedIds : [payload.id];
      if (target.type === 'folder' && target.id) {
        for (const feedId of feedIds) await moveFeedToFolder(feedId, target.id);
      } else if (target.type === 'root') {
        for (const feedId of feedIds) await moveFeedToFolder(feedId, undefined);
      }
      if (feedIds.length > 1) clearFeedSelection();
    } else if (payload.type === 'folder' && target.type === 'folder' && target.id) {
      // 拖到另一个文件夹上 = 成为它的子文件夹（而不是单纯换位置）。
      // 必须挡住「拖到自身或自己的子孙下」，否则会成环。
      const descendantIds = collectDescendantFolderIds(orderedFolders, payload.id);
      if (descendantIds.has(target.id)) {
        setDragging(null);
        return;
      }
      await updateFolder(payload.id, { parentId: target.id });
      await loadFolders();
    } else if (payload.type === 'folder' && target.type === 'root') {
      // 拖到根区域 = 移出父级，回到最外层
      await updateFolder(payload.id, { parentId: undefined });
      await loadFolders();
    }

    setDragging(null);
  };

  const handleDragEnd = async () => {
    if (droppedRef.current) {
      droppedRef.current = false;
      setDragging(null);
      return;
    }

    if (!dragging || dragging.type !== 'feed') {
      setDragging(null);
      return;
    }

    if (dragging.feedIds && dragging.feedIds.length > 1) {
      setDragging(null);
      return;
    }

    const feed = feeds.find(f => f.id === dragging.id);
    if (!feed) {
      setDragging(null);
      return;
    }

    const key = feed.folderId ?? 'root';
    const currentList = orderedFeedsByFolder.get(key);
    if (currentList && currentList.length > 0) {
      const updates = currentList.map((f, i) => ({ id: f.id, sortOrder: i + 1 }));
      await updateFeedSortOrders(updates);
      await loadFeeds();
    }

    setDragging(null);
  };

  const handleDeleteFeed = async (feedId: string) => {
    if (!confirm(t('sidebar.confirmDeleteFeed'))) {
      return;
    }

    try {
      await deleteFeed(feedId);
      if (uiState.selectedFeedId === feedId) {
        setUIState({
          selectedFeedId: undefined,
          selectedArticleId: undefined,
        });
      }
      await loadFeeds();
      await recalcAllFeedUnreadCounts();
    } catch (error) {
      console.error('删除订阅源失败:', error);
      alert(t('sidebar.deleteFeedFailed'));
    }
  };

  const handleToggleFeedPin = async (feedId: string) => {
    await toggleFeedPin(feedId);
    await loadFeeds();
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (!confirm(t('sidebar.confirmDeleteFolder'))) return;
    try {
      await deleteFolder(folderId);
      if (uiState.selectedFolderId === folderId) {
        setUIState({
          selectedFolderId: undefined,
          selectedArticleId: undefined,
        });
      }
      await loadFeeds();
      await loadFolders();
    } catch (error) {
      console.error('删除文件夹失败:', error);
      alert(t('sidebar.deleteFolderFailed'));
    }
  };

  const renderFeedItem = (feed: Feed) => (
    <ContextMenu
      key={feed.id}
      items={[
        {
          label: t('sidebar.refreshFeed'),
          icon: <RefreshCw className="w-4 h-4" />,
          onClick: () => handleRefreshFeed(feed.id, feed.title),
        },
        {
          label: t('sidebar.setColor'),
          icon: <Palette className="w-4 h-4" />,
          onClick: () => openFeedColor(feed),
        },
        {
          label: t('sidebar.editInfo'),
          icon: <Pencil className="w-4 h-4" />,
          onClick: () => setEditingFeed(feed),
        },
        {
          label: t('sidebar.deleteFeed'),
          icon: <Trash2 className="w-4 h-4" />,
          onClick: () => handleDeleteFeed(feed.id),
          variant: 'destructive',
        },
      ]}
    >
      <div className="group relative w-full max-w-full min-w-0">
        <button
          draggable
          data-drag-item="true"
          title={
            settings?.showFeedUpdateTime
              ? t('feedUpdate.hoverHint', {
                  time: latestTimes.has(feed.id)
                    ? formatFeedUpdateAge(latestTimes.get(feed.id), t)
                    : t('feedUpdate.never'),
                })
              : undefined
          }
          onDragStart={e => handleFeedDragStart(e, feed.id)}
          onDragOver={e => handleDragOver(e, { type: 'feed', id: feed.id })}
          onDragEnd={handleDragEnd}
          onDrop={e => e.preventDefault()}
          style={
            feed.color
              ? {
                  backgroundColor: feed.color,
                  color: feed.textColor || readableTextColor(feed.color),
                }
              : undefined
          }
          onMouseDown={event => {
            if (event.shiftKey || event.ctrlKey || event.metaKey) {
              suppressClickRef.current = true;
              window.setTimeout(() => {
                suppressClickRef.current = false;
              }, 1000);
              handleFeedClickWithSelection(event, feed.id);
            }
          }}
          onClick={event => {
            if (suppressClickRef.current) {
              suppressClickRef.current = false;
              return;
            }
            handleFeedClickWithSelection(event, feed.id);
          }}
          className={cn(
            // 订阅源比文件夹层级更细，字号小一号以体现从属关系
            'relative w-full max-w-full min-w-0 flex items-center gap-2 rounded-md min-h-[30px] py-1 text-xs transition-colors',
            // 置顶按钮统一放在行首，图标缩进保持一致
            'pl-8 pr-3',
            uiState.selectedFeedId === feed.id
              ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
              : 'bg-gray-200/80 text-gray-700 hover:bg-gray-300/70 dark:bg-gray-800/60 dark:text-gray-300 dark:hover:bg-gray-700/70',
            selectedFeedIds.has(feed.id) && 'ring-1 ring-inset ring-primary-400 bg-primary-50/70 dark:bg-primary-900/30',
            dragging?.type === 'feed' && dragging.id === feed.id && 'cursor-grabbing opacity-80'
          )}
        >
          <FeedIcon feed={feed} />
          <span className="min-w-0 flex-1 text-left truncate">{feed.title}</span>
          <UnreadActionBadge
            count={feed.unreadCount ?? 0}
            center={centerUnreadBadges}
            onMarkAllRead={() => markFeedAllRead(feed.id, true)}
            onMarkAllUnread={async () => {
              await markFeedAllRead(feed.id, false);
            }}
          />
        </button>
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            handleToggleFeedPin(feed.id);
          }}
          title={t(feed.isPinned ? 'sidebar.unpin' : 'sidebar.pin')}
          aria-label={t(feed.isPinned ? 'sidebar.unpin' : 'sidebar.pin')}
          aria-pressed={!!feed.isPinned}
          className={cn(
            'absolute top-1/2 -translate-y-1/2 rounded-full border border-gray-300/80 bg-gray-200/80 p-0.5 transition-opacity dark:border-gray-600 dark:bg-gray-700/80',
            'left-2',
            'hover:bg-gray-300 dark:hover:bg-gray-600 focus-visible:opacity-100',
            feed.isPinned
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-visible:pointer-events-auto'
          )}
        >
          <Pin
            className={cn(
              'w-3.5 h-3.5',
              feed.isPinned ? 'fill-yellow-500 text-yellow-500' : 'text-gray-400'
            )}
          />
        </button>
      </div>
    </ContextMenu>
  );

  /** 收集某文件夹的所有子孙 id（含自身），用于挡住成环的拖拽 */
  const collectDescendantFolderIds = (list: FolderType[], rootId: string): Set<string> => {
    const ids = new Set<string>([rootId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of list) {
        if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
          ids.add(item.id);
          grew = true;
        }
      }
    }
    return ids;
  };

  /**
   * 渲染一个文件夹及其内容。
   *
   * depth 用于左侧缩进；children 是它的子文件夹，展开时递归渲染。
   * 嵌套层级不设上限，靠缩进体现从属关系。
   */
  const renderFolder = (node: FolderTreeNode, depth = 0) => {
    const { folder } = node;
    const folderFeeds = orderedFeedsByFolder.get(folder.id) ?? [];
    const isExpanded = folder.isExpanded ?? true;
    const isSelected = uiState.selectedFolderId === folder.id;
    const isDropTarget = dropTarget?.type === 'folder' && dropTarget.id === folder.id;
    // 每层只相对父级缩进一级；width 同步减掉缩进，保证各层右边缘对齐
    const indentStyle = depth > 0
      ? { marginLeft: `${FOLDER_INDENT}px`, width: `calc(100% - ${FOLDER_INDENT}px)` }
      : undefined;
    const tint = FOLDER_DEPTH_TINTS[Math.min(depth, FOLDER_DEPTH_TINTS.length - 1)];
    const folderFeedIdsForNode = folderFeedIds.get(folder.id) ?? [];
    const folderUnreadCount = folderFeedIdsForNode.reduce(
      (sum, feedId) => sum + (feedUnreadById.get(feedId) || 0),
      0
    );
    const isFolderMultiSelected =
      selectedFolderIds.has(folder.id) ||
      (folderFeedIdsForNode.length > 0 &&
        folderFeedIdsForNode.every(feedId => selectedFeedIds.has(feedId)));
    const childItems: Array<
      | { type: 'folder'; node: FolderTreeNode }
      | { type: 'feed'; feed: Feed }
    > = [
      ...node.children.map(child => ({ type: 'folder' as const, node: child })),
      ...folderFeeds.map(feed => ({ type: 'feed' as const, feed })),
    ];

    return (
      <div
        key={folder.id}
        style={indentStyle}
        className="w-full max-w-full overflow-hidden space-y-0"
      >
        <ContextMenu
          items={[
            {
              label: t('sidebar.addSubfolder'),
              icon: <FolderPlus className="w-4 h-4" />,
              onClick: () => {
                // 记住目标父级，交给 AddFolderDialog 预选
                setAddSubfolderParent(folder.id);
                setShowAddFolder(true);
              },
            },
            {
              label: t('sidebar.refreshFolderFeeds'),
              icon: <RefreshCw className="w-4 h-4" />,
              onClick: () => handleRefreshFolder(folder.id, folder.name, folderFeedIdsForNode.length),
            },
            {
              label: t('sidebar.setColor'),
              icon: <Palette className="w-4 h-4" />,
              onClick: () => openFolderColor(folder),
            },
            {
              label: t('sidebar.editInfo'),
              icon: <Pencil className="w-4 h-4" />,
              onClick: () => setRenameFolder(folder),
            },
            {
              label: t('sidebar.deleteFolder'),
              icon: <Trash2 className="w-4 h-4" />,
              onClick: () => handleDeleteFolder(folder.id),
              variant: 'destructive',
            },
          ]}
        >
          <div
            draggable
            data-drag-item="true"
            onDragStart={e => handleDragStart(e, { type: 'folder', id: folder.id })}
            onDragOver={e => handleDragOver(e, { type: 'folder', id: folder.id })}
            onDragLeave={handleDragLeave}
            onDrop={e => handleDrop(e, { type: 'folder', id: folder.id })}
            onDragEnd={() => dragging?.type === 'folder' && setDragging(null)}
            style={
              folder.color
                ? {
                    backgroundColor: folder.color,
                    color: folder.textColor || readableTextColor(folder.color),
                  }
                : undefined
            }
            className={cn(
              // 文件夹是分组容器，用更深的底色 + 加粗与订阅源区分开
              'flex w-full max-w-full min-w-0 overflow-hidden items-center gap-1 rounded-md text-sm font-semibold transition-colors',
              tint.bg,
              tint.hover,
              isSelected && 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400',
              isFolderMultiSelected && 'ring-1 ring-inset ring-primary-400',
              isDropTarget && 'ring-2 ring-primary-500/50',
              'cursor-pointer'
            )}
          >
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                handleToggleFolderExpand(folder);
              }}
              title={isExpanded ? t('sidebar.collapse') : t('sidebar.expand')}
              aria-label={isExpanded ? t('sidebar.collapse') : t('sidebar.expand')}
              className="flex w-6 items-center justify-center self-stretch rounded-l-md p-1 hover:bg-gray-400/30 dark:hover:bg-gray-600/50"
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4 text-gray-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-gray-500" />
              )}
            </button>
            <button
              type="button"
              onMouseDown={event => {
                if (event.shiftKey || event.ctrlKey || event.metaKey) {
                  suppressClickRef.current = true;
                  window.setTimeout(() => {
                    suppressClickRef.current = false;
                  }, 1000);
                  handleFolderClickWithSelection(event, folder.id, folderFeedIdsForNode);
                }
              }}
              onClick={event => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                handleFolderClickWithSelection(event, folder.id, folderFeedIdsForNode);
              }}
              className="flex-1 min-w-0 flex items-center gap-2 pl-1 pr-3 py-1.5 min-h-9 text-left"
            >
              <Folder className="w-4 h-4 flex-shrink-0 text-gray-700 dark:text-gray-300" />
              <span className="min-w-0 flex-1 truncate">{folder.name}</span>
              <UnreadActionBadge
                count={folderUnreadCount}
                center={centerUnreadBadges}
                onMarkAllRead={() => markFolderAllRead(folder.id, true)}
                onMarkAllUnread={async () => {
                  await markFolderAllRead(folder.id, false);
                }}
              />
            </button>
          </div>
        </ContextMenu>
        {isExpanded && (
          <div className="relative w-full max-w-full overflow-hidden space-y-0">
            {childItems.map((item, index) => {
              const isLast = index === childItems.length - 1;
              // 文件夹行高 36px、订阅源行高 30px；分支要落在各自行的垂直中心
              const rowMid = item.type === 'folder' ? 18 : 15;
              const previousItem = index > 0 ? childItems[index - 1] : null;
              // 同级兄弟之间用 4px 的小间隔；进入/退出文件夹组（不同级）保留 8px
              const itemPad =
                index === 0 || item.type === 'folder' || previousItem?.type === 'folder'
                  ? 8
                  : 4;
              return (
                <div
                  key={item.type === 'folder' ? item.node.folder.id : item.feed.id}
                  className="relative"
                  style={itemPad ? { paddingTop: `${itemPad}px` } : undefined}
                >
                  {/* 竖线从父级下箭头位置往下走；最后一项只画到自身中线，避免尾部多出一截 */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-0 w-0.5 bg-gray-300 dark:bg-gray-600"
                    style={isLast ? { height: `${itemPad + rowMid}px` } : { bottom: 0 }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 h-0.5 w-2 bg-gray-300 dark:bg-gray-600"
                    style={{ top: `${itemPad + rowMid}px` }}
                  />
                  {item.type === 'folder' ? (
                    renderFolder(item.node, depth + 1)
                  ) : (
                    <div className="ml-5">{renderFeedItem(item.feed)}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // 未分类的标题行：粘性小标签，不再作为唯一的投放目标
  // 未分类标题行（只在有未分类订阅源时出现）
  const rootDropZone = rootFeeds.length > 0 ? (
    <div className="px-3 pb-1 pt-2 text-xs font-medium text-gray-500 dark:text-gray-400">
      {t('sidebar.uncategorized')}
    </div>
  ) : null;

  /**
   * 底部空白投放区：只占列表下方的剩余空间，不覆盖整个侧栏。
   * 拖拽悬停时显示虚线框，松手即把订阅源移到根级（未分类）。
   */
  const bottomDropZone = (
    <div
      data-root-drop-zone="true"
      onDragOver={e => handleDragOver(e, { type: 'root' })}
      onDragLeave={handleZoneDragLeave}
      onDrop={e => void handleDrop(e, { type: 'root' })}
      className={cn(
        'mt-1 min-h-[48px] flex-1 rounded-md border-2 border-dashed transition-colors',
        dropTarget?.type === 'root'
          ? 'border-primary-500 bg-primary-50/60 dark:bg-primary-900/20'
          : 'border-transparent'
      )}
    >
      {dropTarget?.type === 'root' && (
        <div className="flex h-full items-center justify-center text-xs text-primary-600 dark:text-primary-400">
          {t('sidebar.dropToUncategorized')}
        </div>
      )}
    </div>
  );

  return (
    <div className="h-full w-full max-w-full min-w-0 overflow-hidden flex flex-col">
      <div className="h-[50px] p-3 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between">
        <h2 className="font-semibold text-sm text-gray-900 dark:text-gray-100">{t('sidebar.feeds')}</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              loadFilters();
              setShowFilters(true);
            }}
            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
            title="过滤规则"
          >
            <Filter className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowUpdateOverview(true)}
            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
            title={t('sidebar.updateOverview')}
            aria-label={t('sidebar.updateOverview')}
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowAddFeed(true)}
            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
            title={t('sidebar.addFeed')}
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowAddFolder(true)}
            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
            title={t('sidebar.addFolder')}
          >
            <FolderPlus className="w-4 h-4" />
          </button>
        </div>
      </div>

        <div className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex min-h-full w-full flex-col gap-3 overflow-x-hidden p-2">
          <div className="w-full max-w-full rounded-lg bg-white/80 dark:bg-gray-800/80 p-1.5 space-y-0.5 shadow-sm">
            <button
              onClick={handleAllItemsClick}
              className={cn(
                'w-full max-w-full min-w-0 flex items-center gap-2 rounded-md py-2 text-sm transition-colors',
                centerUnreadBadges ? 'pl-3 pr-1.5' : 'px-3',
                'hover:bg-gray-100 dark:hover:bg-gray-700',
                isAllItemsSelected
                  ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                  : 'text-gray-700 dark:text-gray-300'
              )}
            >
              <Rss className="w-4 h-4 flex-shrink-0" />
              <span className="min-w-0 flex-1 text-left truncate">全部文章</span>
            </button>

            <button
              onClick={handleUnreadClick}
              className={cn(
                'w-full max-w-full min-w-0 flex items-center gap-2 rounded-md py-2 text-sm transition-colors',
                centerUnreadBadges ? 'pl-3 pr-1.5' : 'px-3',
                'hover:bg-gray-100 dark:hover:bg-gray-700',
                isUnreadSelected
                  ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                  : 'text-gray-700 dark:text-gray-300'
              )}
            >
              <Mail className="w-4 h-4 flex-shrink-0" />
              <span className="min-w-0 flex-1 text-left truncate">{t('sidebar.myUnread')}</span>
              {wrapUnreadBadge(<CountBadge count={totalUnread} large />)}
            </button>

            <button
              onClick={handleStarredClick}
              className={cn(
                'w-full max-w-full min-w-0 flex items-center gap-2 rounded-md py-2 text-sm transition-colors',
                centerUnreadBadges ? 'pl-3 pr-1.5' : 'px-3',
                'hover:bg-gray-100 dark:hover:bg-gray-700',
                isStarredSelected
                  ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                  : 'text-gray-700 dark:text-gray-300'
              )}
            >
              <Star className="w-4 h-4 flex-shrink-0" />
              <span className="min-w-0 flex-1 text-left truncate">{t('sidebar.myStarred')}</span>
              {wrapUnreadBadge(<CountBadge count={starredCount} tone="starred" large />)}
            </button>

            {settings?.enableDailyDigest && (
              <button
                onClick={handleDigestClick}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors',
                  'hover:bg-gray-100 dark:hover:bg-gray-700',
                  isDigestSelected
                    ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                    : 'text-gray-700 dark:text-gray-300'
                )}
              >
                <Newspaper className="w-4 h-4 flex-shrink-0" />
                <span className="flex-1 text-left">今日简报</span>
              </button>
            )}
          </div>

          <div className="w-full max-w-full overflow-hidden space-y-1">
            {folderTree.map(node => renderFolder(node))}

            {rootDropZone}
            {rootFeeds.map(feed => renderFeedItem(feed))}
          </div>

            {bottomDropZone}
        </div>
        </div>

        {selectedFeedIds.size + selectedFolderIds.size > 1 && (
          <div className="flex items-center gap-2 border-t border-gray-200 p-2 dark:border-gray-800">
            <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
              {t('sidebar.selectedCount', {
                count: selectedFeedIds.size + selectedFolderIds.size,
              })}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs"
                onClick={handleRefreshSelected}
                title={t('sidebar.refreshSelected')}
              >
                <RefreshCw className="mr-1 h-3.5 w-3.5" />
                {t('sidebar.refreshSelected')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs"
                onClick={openSelectionColor}
                title={t('sidebar.setColor')}
              >
                <Palette className="mr-1 h-3.5 w-3.5" />
                {t('sidebar.setColor')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs"
                onClick={() => setShowMoveFeeds(true)}
                title={t('sidebar.moveSelected')}
              >
                <Folder className="mr-1 h-3.5 w-3.5" />
                {t('sidebar.moveSelected')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
                onClick={handleDeleteSelected}
                title={t('sidebar.deleteSelected')}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" />
                {t('sidebar.deleteSelected')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs text-gray-500"
                onClick={clearFeedSelection}
              >
                {t('sidebar.clearSelection')}
              </Button>
            </div>
          </div>
        )}

        <AddFolderDialog
          open={showAddFolder}
          onOpenChange={open => {
            setShowAddFolder(open);
            if (!open) setAddSubfolderParent(undefined);
          }}
          onFolderAdded={loadFolders}
          defaultParentId={addSubfolderParent}
        />
        <AddFeedDialog
          open={showAddFeed}
          onOpenChange={setShowAddFeed}
          onFeedAdded={loadFeeds}
        />
        <FolderRenameDialog
          open={!!renameFolder}
          onOpenChange={open => !open && setRenameFolder(null)}
          folder={renameFolder}
          onRenamed={() => setRenameFolder(null)}
        />
        <EditFeedDialog
          open={!!editingFeed}
          onOpenChange={open => !open && setEditingFeed(null)}
          feed={editingFeed}
          onSaved={() => {
            setEditingFeed(null);
            loadFeeds();
          }}
        />
        <MoveFeedsDialog
          open={showMoveFeeds}
          onOpenChange={setShowMoveFeeds}
          feedIds={Array.from(selectedFeedIds)}
          onMoved={() => {
            clearFeedSelection();
            loadFeeds();
          }}
        />
        <ColorPickerDialog
          open={!!colorTarget}
          onOpenChange={open => !open && setColorTarget(null)}
          title={colorTarget?.title ?? t('sidebar.setColor')}
          value={colorTarget?.value}
          textValue={colorTarget?.textValue}
          onSelect={(color, textColor) => void applyColor(color, textColor)}
        />
        <FeedUpdateOverviewDialog
          open={showUpdateOverview}
          onOpenChange={setShowUpdateOverview}
        />

        {/* Filter Rules Dialog */}
        {showFilters && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
            <div className="bg-white dark:bg-gray-900 rounded-lg shadow-xl p-6 w-full max-w-md max-h-[80vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">过滤规则</h2>
                <button
                  onClick={() => setShowFilters(false)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                >
                  ✕
                </button>
              </div>
              <FilterList
                filters={filters}
                feedOptions={feeds.map(f => ({ id: f.id, title: f.title }))}
                onAdd={addFilter}
                onUpdate={updateFilter}
                onDelete={removeFilter}
                onToggle={(id, enabled) => updateFilter(id, { enabled })}
              />
            </div>
          </div>
        )}
    </div>
  );
};
