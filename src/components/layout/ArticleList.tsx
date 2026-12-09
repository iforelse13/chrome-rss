import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { Star, Circle, Download, RefreshCw, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/store';
import {
  db,
  getArticlesByFeed,
  getArticlesByFeedIds,
  getFeedsByFolderTree,
  bulkUpdateArticlesReadStatus,
  markArticleAsRead as persistReadStatus,
  updateArticleStarStatus,
} from '@/lib/storage/db';
import type { Article } from '@/types';
import type { ArticlePresentation } from '@/lib/ai/presentation';
import { getArticlePresentations } from '@/lib/ai/presentation';
import { cn, formatRelativeTime, stripHtml, truncateText } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { ArticleContextMenu } from './ArticleContextMenu';
import { updateUnreadBadge } from '@/lib/chrome/badge';
import { showProgressToast, showToast } from '@/lib/chrome/download-toast';
import { shouldAutoMarkRead } from '@/lib/utils/auto-read';
import { collectTorrents } from '@/lib/chrome/torrent';
import { emitArticleUpdated, subscribeArticleUpdated } from '@/lib/events/articles';
import { groupExactDuplicateArticles, type ArticleGroupItem } from '@/lib/utils/article-identity';

export const ArticleList: React.FC = () => {
  const { t } = useTranslation();
  const { uiState, setUIState, feeds, folders, updateFeedLocal, loadFeeds, settings } = useAppStore();
  const [articles, setArticles] = useState<ArticleGroupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [refreshingTarget, setRefreshingTarget] = useState(false);
  const [presentations, setPresentations] = useState<Map<string, ArticlePresentation>>(new Map());
  const attemptedTitleTranslationsRef = useRef<Set<string>>(new Set());
  const titleTranslationInFlightRef = useRef(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const markingRef = useRef<Set<string>>(new Set());

  // Stable Scroller reference so Virtuoso never unmounts/remounts its scroll container
  // (an inline component object would create a new type on every render, resetting scroll to 0).
  const VirtuosoScroller = useMemo(
    () =>
      React.forwardRef<HTMLDivElement>((props, ref) => (
        <div
          {...props}
          ref={(node: HTMLDivElement | null) => {
            scrollerRef.current = node;
            if (typeof ref === 'function') ref(node);
            else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
          }}
        />
      )),
    []
  );

  const feedTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    feeds.forEach(feed => {
      map.set(feed.id, feed.title || feed.url);
    });
    return map;
  }, [feeds]);

  const feedIdentityKey = useMemo(
    () => feeds.map(feed => `${feed.id}:${feed.title || feed.url || ''}`).join('|'),
    [feeds]
  );

  const [refreshVersion, setRefreshVersion] = useState(0);
  useEffect(() => {
    const listener = (message: { type?: string }) => {
      if (message?.type === 'FEEDS_UPDATED') setRefreshVersion(version => version + 1);
    };
    chrome.runtime?.onMessage?.addListener(listener);
    return () => chrome.runtime?.onMessage?.removeListener(listener);
  }, []);

  const articleMap = useMemo(() => new Map(articles.map(a => [a.id, a])), [articles]);

  const selectedFolderFeedCount = useMemo(() => {
    const folderId = uiState.selectedFolderId;
    if (!folderId) return 0;
    const folderIds = new Set<string>([folderId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const folder of folders) {
        if (folder.parentId && folderIds.has(folder.parentId) && !folderIds.has(folder.id)) {
          folderIds.add(folder.id);
          grew = true;
        }
      }
    }
    return feeds.filter(feed => !!feed.folderId && folderIds.has(feed.folderId)).length;
  }, [uiState.selectedFolderId, folders, feeds]);


  useEffect(() => {
    loadArticles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    uiState.selectedFeedId,
    uiState.selectedFolderId,
    uiState.filterBy,
    uiState.searchQuery,
    feedIdentityKey,
    refreshVersion,
  ]);

  useEffect(() => {
    let cancelled = false;
    getArticlePresentations(articles.map(article => article.id))
      .then(result => {
        if (!cancelled) setPresentations(result);
      })
      .catch(error => console.error('Failed to load article AI presentation:', error));
    return () => {
      cancelled = true;
    };
  }, [articles]);

  useEffect(() => {
    if (!settings?.aiAutoTranslateTitles || !settings.enableAI || articles.length === 0) return;
    if (titleTranslationInFlightRef.current) return;
    const candidates = articles
      .filter(article =>
        !presentations.get(article.id)?.title &&
        !attemptedTitleTranslationsRef.current.has(article.id) &&
        /[A-Za-z]{4}/.test(article.title) &&
        !/[㐀-鿿]/.test(article.title)
      )
      .slice(0, settings.aiTitleTranslationBatchLimit || 40)
      .map(article => ({ articleId: article.id, title: article.title }));
    if (candidates.length === 0) return;
    candidates.forEach(article => attemptedTitleTranslationsRef.current.add(article.articleId));
    titleTranslationInFlightRef.current = true;
    chrome.runtime.sendMessage({
      type: 'TRANSLATE_TITLES_AI',
      payload: { articles: candidates, targetLanguage: settings.translationTargetLanguage || 'zh-CN' },
    }).then(() => getArticlePresentations(articles.map(article => article.id)))
      .then(setPresentations)
      .catch(error => console.error('Failed to auto-translate titles:', error))
      .finally(() => {
        titleTranslationInFlightRef.current = false;
      });
  }, [articles, presentations, settings?.aiAutoTranslateTitles, settings?.enableAI, settings?.aiTitleTranslationBatchLimit, settings?.translationTargetLanguage]);

  useEffect(() => {
    const unsubscribe = subscribeArticleUpdated(({ id, updates }) => {
      setArticles(prev => {
        let affected = false;
        let next = prev.map(article => {
          if (article.id !== id) {
            return article;
          }
          affected = true;
          return { ...article, ...updates };
        });

        if (!affected) {
          if (
            (uiState.filterBy === 'starred' && updates.isStarred) ||
            (uiState.filterBy === 'unread' && updates.isRead === false)
          ) {
            loadArticles();
          }
          return prev;
        }

        if (uiState.filterBy === 'starred' && updates.isStarred === false) {
          next = next.filter(article => article.id !== id);
        }

        if (uiState.filterBy === 'unread' && updates.isRead === true) {
          if (settings?.removeScrollReadInUnreadMode) {
            next = next.filter(article => article.id !== id);
          }
        }

        return next;
      });
    });

    return () => {
      unsubscribe();
    };
  }, [uiState.filterBy, settings?.removeScrollReadInUnreadMode]);

  useEffect(() => {
    if (!settings?.markAsReadOnScroll) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const handle = () => maybeAutoRead();
    scroller.addEventListener('scroll', handle, { passive: true });
    // run once on mount/data change
    requestAnimationFrame(() => maybeAutoRead());

    return () => {
      scroller.removeEventListener('scroll', handle);
    };
  }, [settings?.markAsReadOnScroll, articles, uiState.selectedFeedId, uiState.selectedFolderId, uiState.filterBy]);

  const loadArticles = async () => {
    setLoading(true);
    try {
      const applySearchFilter = (list: Article[]) => {
        const query = uiState.searchQuery.trim().toLowerCase();
        if (!query) {
          return list;
        }

        return list.filter(article => {
          const baseTexts = [
            article.title,
            stripHtml(article.description || ''),
            stripHtml(article.content || ''),
            article.author || '',
            feedTitleMap.get(article.feedId) || '',
          ];

          return baseTexts.some(text => text.toLowerCase().includes(query));
        });
      };

      let list: Article[];
      if (uiState.selectedFeedId) {
        list = await getArticlesByFeed(uiState.selectedFeedId, { unreadOnly: uiState.filterBy === 'unread' });
      } else if (uiState.selectedFolderId) {
        const folderFeeds = await getFeedsByFolderTree(uiState.selectedFolderId);
        list = await getArticlesByFeedIds(folderFeeds.map(feed => feed.id), {
          unreadOnly: uiState.filterBy === 'unread', starredOnly: uiState.filterBy === 'starred',
        });
      } else {
        list = await db.articles.toArray();
        if (uiState.filterBy === 'unread') list = list.filter(article => !article.isRead);
        if (uiState.filterBy === 'starred') list = list.filter(article => article.isStarred);
        list.sort((a, b) => b.pubDate - a.pubDate);
      }
      const filtered = applySearchFilter(list);
      // 单个订阅源视图保留该源自己的全部文章；全部/文件夹视图把
      // 标题、发布时间、正文完全相同的文章合并成一条。
      const displayArticles: ArticleGroupItem[] = uiState.selectedFeedId
        ? filtered
        : groupExactDuplicateArticles(filtered);
      setArticles(displayArticles);
      if (
        uiState.selectedArticleId &&
        !displayArticles.some(article => article.id === uiState.selectedArticleId)
      ) {
        const owner = displayArticles.find(article =>
          article.duplicateArticleIds?.includes(uiState.selectedArticleId!)
        );
        setUIState({ selectedArticleId: owner?.id });
      }
    } catch (error) {
      console.error('Failed to load articles:', error);
    } finally {
      setLoading(false);
    }
  };

  const markRead = async (article: Article, source: 'click' | 'scroll') => {
    if (article.isRead) return;
    const result = await persistReadStatus(article.id);
    if (!result) return;
    if (result.feedCounts) {
      result.feedCounts.forEach((count, feedId) => {
        updateFeedLocal(feedId, { unreadCount: count });
      });
    } else {
      updateFeedLocal(result.feedId, { unreadCount: result.unreadCount });
    }
    emitArticleUpdated(article.id, { isRead: true, readAt: result.readAt }, { isRead: false }, source);
    await updateUnreadBadge();
  };

  const handleArticleClick = async (article: Article) => {
    setUIState({ selectedArticleId: article.id });
    await markRead(article, 'click');
  };

  const markArticleAsRead = async (article: Article) => {
    if (!settings?.markAsReadOnScroll) return;
    try {
      await markRead(article, 'scroll');
    } catch (error) {
      console.error('Failed to auto-mark read:', error);
    }
  };

  const markArticleAsReadById = (id: string) => {
    const article = articleMap.get(id);
    if (!article || article.isRead) return;
    if (markingRef.current.has(id)) return;
    markingRef.current.add(id);
    markArticleAsRead(article).finally(() => markingRef.current.delete(id));
  };

  const maybeAutoRead = () => {
    if (!settings?.markAsReadOnScroll) return;
    const threshold = headerRef.current?.getBoundingClientRect().bottom ?? 0;

    itemRefs.current.forEach((node, id) => {
      if (!node) return;
      const rect = node.getBoundingClientRect();

      // 只标记「已经整条滚出可视区上方」的文章。
      // 原来只比较 top <= threshold，会让刚打开、仍在可视区内的第一篇
      // 被立刻标为已读（它的 top 恰好在阈值附近）。这里额外要求元素的
      // 底边也已越过阈值，即确实滚过去了，而不是仅仅贴近顶部。
      if (rect.bottom > threshold) return;

      markArticleAsReadById(id);
    });
  };

  const handleBulkMark = async (isRead: boolean) => {
    if (bulkProcessing || articles.length === 0) return;

    setBulkProcessing(true);
    try {
      const timestamp = isRead ? Date.now() : undefined;
      const unreadMap = await bulkUpdateArticlesReadStatus(articles, isRead);
      await loadArticles();

      unreadMap.forEach((count, feedId) => {
        updateFeedLocal(feedId, { unreadCount: count });
      });

      await updateUnreadBadge();

      if (uiState.selectedArticleId) {
        const selectedTarget = articles.find(
          article => article.id === uiState.selectedArticleId
        );
        if (selectedTarget && selectedTarget.isRead !== isRead) {
          emitArticleUpdated(
            selectedTarget.id,
            { isRead, readAt: timestamp },
            { isRead: selectedTarget.isRead }
          );
        }
      }
    } catch (error) {
      console.error('Failed to update articles read status:', error);
      await loadFeeds();
    } finally {
      setBulkProcessing(false);
      if (uiState.filterBy === 'unread' && isRead) {
        setUIState({ selectedArticleId: undefined });
      }
    }
  };

  const handleRefreshTarget = () => {
    const feedId = uiState.selectedFeedId;
    const folderId = uiState.selectedFolderId;
    if ((!feedId && !folderId) || refreshingTarget) return;

    setRefreshingTarget(true);
    const total = feedId ? 1 : selectedFolderFeedCount;
    const dismissProgress = showProgressToast(
      t('toolbar.refreshProgress', { current: 0, total })
    );
    const message = feedId
      ? { type: 'UPDATE_FEED', feedId }
      : { type: 'UPDATE_FOLDER_FEEDS', folderId };

    chrome.runtime?.sendMessage(
      message,
      (response?: { success?: boolean; error?: string; failedTitles?: string[] }) => {
        dismissProgress();
        setRefreshingTarget(false);
        if (chrome.runtime.lastError) {
          console.error('Failed to refresh selection:', chrome.runtime.lastError.message);
          showToast(t('toolbar.refreshFailed'));
          return;
        }
        if (response && !response.success) {
          console.error('Failed to refresh selection:', response.error);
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

  const handleToggleRead = async (article: Article) => {
    const newIsRead = !article.isRead;
    try {
      const result = await persistReadStatus(article.id, newIsRead);
      if (!result) return;
      const updates = { isRead: newIsRead, readAt: result.readAt };
      if (result.feedCounts) {
        result.feedCounts.forEach((count, feedId) => {
          updateFeedLocal(feedId, { unreadCount: count });
        });
      } else {
        updateFeedLocal(result.feedId, { unreadCount: result.unreadCount });
      }

      setArticles(prev => {
        let next = prev.map(item =>
          item.id === article.id ? { ...item, ...updates } : item
        );
        if (newIsRead && uiState.filterBy === 'unread') {
          next = next.filter(item => item.id !== article.id);
        }
        return next;
      });

      if (newIsRead && uiState.filterBy === 'unread' && uiState.selectedArticleId === article.id) {
        setUIState({ selectedArticleId: undefined });
      }

      emitArticleUpdated(article.id, updates, { isRead: article.isRead });
      await updateUnreadBadge();
    } catch (error) {
      console.error('Failed to toggle read status:', error);
    }
  };

  const handleToggleStar = async (article: Article) => {
    const newStarred = !article.isStarred;
    const updates: Partial<Article> = {
      isStarred: newStarred,
      starredAt: newStarred ? Date.now() : undefined,
    };

    try {
      await updateArticleStarStatus(article.id, newStarred);
      setArticles(prev => {
        let next = prev.map(item =>
          item.id === article.id ? { ...item, ...updates } : item
        );

        if (!newStarred && uiState.filterBy === 'starred') {
          next = next.filter(item => item.id !== article.id);
        }

        return next;
      });

      emitArticleUpdated(article.id, updates, { isStarred: article.isStarred });

      if (
        !newStarred &&
        uiState.filterBy === 'starred' &&
        uiState.selectedArticleId === article.id
      ) {
        setUIState({ selectedArticleId: undefined });
      }
    } catch (error) {
      console.error('Failed to update star status:', error);
    }
  };

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-gray-500">
        {t('common.loading')}
      </div>
    );
  }

  if (articles.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-gray-500">
        {t('articleList.noArticles')}
      </div>
    );
  }

  return (
    <div className="h-full">
      <div
        ref={headerRef}
        className="h-[50px] p-3 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-1">
          {(['all', 'unread', 'starred'] as const).map(filter => (
            <button
              key={filter}
              onClick={() => setUIState({ filterBy: filter })}
              className={cn(
                'px-2 py-0.5 text-xs rounded-md transition-colors',
                uiState.filterBy === filter
                  ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-medium'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              )}
            >
              {t(`articleList.filter${filter.charAt(0).toUpperCase() + filter.slice(1)}`)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="px-2 text-xs"
              disabled={(!uiState.selectedFeedId && !uiState.selectedFolderId) || refreshingTarget || bulkProcessing}
              onClick={handleRefreshTarget}
              title={t('toolbar.refresh')}
            >
              <RefreshCw className={cn('w-3.5 h-3.5 mr-1', refreshingTarget && 'animate-spin')} />
              {t('toolbar.refresh')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-2 text-xs"
              disabled={bulkProcessing || articles.length === 0}
              onClick={() => handleBulkMark(true)}
            >
              {t('articleList.markAllRead')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-2 text-xs"
              disabled={bulkProcessing || articles.length === 0}
              onClick={() => handleBulkMark(false)}
            >
              {t('articleList.markAllUnread')}
            </Button>
          </div>
      </div>

      <Virtuoso
        style={{ height: 'calc(100% - 50px)' }}
        data={articles}
        components={{ Scroller: VirtuosoScroller }}
        itemContent={(_index, article) => (
          <ArticleItem
            key={article.id}
            article={article}
            isSelected={uiState.selectedArticleId === article.id}
            onClick={() => handleArticleClick(article)}
            onToggleStar={() => handleToggleStar(article)}
            onToggleRead={() => handleToggleRead(article)}
            onAutoRead={() => markArticleAsRead(article)}
            registerRef={node => {
              if (node) itemRefs.current.set(article.id, node);
              else itemRefs.current.delete(article.id);
            }}
            enableAutoRead={!!settings?.markAsReadOnScroll}
            getThreshold={() => headerRef.current?.getBoundingClientRect().bottom ?? 0}
            titleLines={settings?.articleTitleLines ?? 3}
            excerptLines={settings?.articleExcerptLines ?? 1}
            presentation={presentations.get(article.id)}
            duplicateFeedTitles={
              article.duplicateFeedIds?.map(feedId => feedTitleMap.get(feedId) ?? feedId)
            }
          />
        )}
      />
    </div>
  );
};

interface ArticleItemProps {
  article: Article;
  isSelected: boolean;
  onClick: () => void;
  onToggleStar: () => void;
  onToggleRead: () => void;
  onAutoRead: () => void;
  registerRef: (node: HTMLDivElement | null) => void;
  enableAutoRead: boolean;
  getThreshold: () => number;
  titleLines: 1 | 2 | 3;
  excerptLines: 1 | 2 | 3;
  presentation?: ArticlePresentation;
  duplicateFeedTitles?: string[];
}

const ArticleItem: React.FC<ArticleItemProps> = ({
  article,
  isSelected,
  onClick,
  onToggleStar,
  onToggleRead,
  onAutoRead,
  enableAutoRead,
  registerRef,
  getThreshold,
  titleLines,
  excerptLines,
  presentation,
  duplicateFeedTitles,
}) => {
  const itemRef = useRef<HTMLDivElement | null>(null);
  const hasMarkedRef = useRef(false);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const { t } = useTranslation();

  // 回调与阈值放进 ref：它们每帧都会产生新引用，若作为 effect 依赖会让
  // effect 反复重建、hasMarkedRef 被重置，用户手动标回未读后会被立刻改回已读。
  const getThresholdRef = useRef(getThreshold);
  const onAutoReadRef = useRef(onAutoRead);
  getThresholdRef.current = getThreshold;
  onAutoReadRef.current = onAutoRead;

  useEffect(() => {
    if (!enableAutoRead) return;
    const node = itemRef.current;
    if (!node) return;

    hasMarkedRef.current = article.isRead;

    const check = () => {
      const rect = node.getBoundingClientRect();
      const shouldMark = shouldAutoMarkRead({
        itemTop: rect.top,
        itemBottom: rect.bottom,
        threshold: getThresholdRef.current(),
        isRead: article.isRead,
        alreadyMarked: hasMarkedRef.current,
      });
      if (!shouldMark) return;
      hasMarkedRef.current = true;
      onAutoReadRef.current();
    };

    const observer = new IntersectionObserver(() => check(), {
      root: null,
      threshold: 0,
    });
    observer.observe(node);
    check();

    return () => observer.disconnect();
    // 只在「已读状态」与「是否启用」变化时重建：这两个是语义上的触发条件，
    // 其余依赖走 ref，避免每帧重建
  }, [article.isRead, enableAutoRead]);

  const handleStarClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleStar();
  };

  const handleReadClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleRead();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // 键盘菜单键（Shift+F10）触发时没有鼠标坐标，退回到条目左上角，
    // 否则菜单会跑到视口 (0,0)。越界部分由菜单自己夹回可视区。
    if (e.clientX === 0 && e.clientY === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      setMenuPosition({ x: rect.left + 8, y: rect.top + 8 });
      return;
    }
    setMenuPosition({ x: e.clientX, y: e.clientY });
  };

  const closeContextMenu = useCallback(() => setMenuPosition(null), []);

  const hasSummary = !!article.summary?.text;
  // 列表里只做一个极轻量的种子标记，详细数据留给阅读器
  const hasTorrent = collectTorrents(article).length > 0;
  
  const description = article.description || article.content || '';
  const plainText = stripHtml(description);
  const excerpt = hasSummary
    ? article.summary!.text
    : truncateText(plainText, 120);

   const titleClass = titleLines === 1 ? 'truncate' : titleLines === 2 ? 'line-clamp-2' : 'line-clamp-3';
  const excerptClass = excerptLines === 1 ? 'line-clamp-1' : excerptLines === 2 ? 'line-clamp-2' : 'line-clamp-3';

  return (
    <div
      ref={node => {
        itemRef.current = node;
        registerRef(node);
      }}
      onClick={onClick}
      onContextMenu={handleContextMenu}
      className={cn(
        'p-3 border-b border-gray-200 dark:border-gray-800 cursor-pointer transition-colors',
        'hover:bg-gray-50 dark:hover:bg-gray-800',
        isSelected && 'bg-primary-50 dark:bg-primary-900/20',
        !article.isRead && 'font-semibold'
      )}
    >
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            {!article.isRead && (
              <Circle className="w-2 h-2 fill-primary-600 text-primary-600 flex-shrink-0" />
            )}
            <h3 className={cn('text-sm text-gray-900 dark:text-gray-100', titleClass)} title={presentation?.title?.originalTitle}>
              {presentation?.title?.translatedTitle || article.title}
            </h3>
          </div>

          <p className={cn('text-xs text-gray-600 dark:text-gray-400 mb-2', excerptClass)}>
            {excerpt}
          </p>

          {article.summary?.tags && article.summary.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {article.summary.tags.map(tag => (
                <span key={tag} className="inline-block rounded-full bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-[11px] text-gray-600 dark:text-gray-400">
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span>{formatRelativeTime(article.pubDate)}</span>
            {article.author && (
              <>
                <span>•</span>
                <span className="truncate">{article.author}</span>
              </>
            )}
            {duplicateFeedTitles && duplicateFeedTitles.length > 1 && (
              <>
                <span>•</span>
                <span
                  className="inline-flex items-center gap-0.5 flex-shrink-0 text-primary-600 dark:text-primary-400"
                  title={t('articleList.duplicateSourceHint', {
                    sources: duplicateFeedTitles.join(' / '),
                  })}
                >
                  <Layers className="w-3 h-3" />
                  {t('articleList.duplicateSourceCount', {
                    count: duplicateFeedTitles.length,
                  })}
                </span>
              </>
            )}
            {hasTorrent && (
              <>
                <span>•</span>
                <span
                  className="inline-flex items-center gap-0.5 flex-shrink-0"
                  title={t('articleReader.containsTorrent')}
                >
                  <Download className="w-3 h-3 text-primary-600" />
                  {article.seeders !== undefined && (
                    <span className={article.seeders >= 10 ? 'text-green-600' : ''}>
                      {article.seeders}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1 flex-shrink-0">
          <button
            onClick={handleStarClick}
            className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
          >
            <Star
              className={cn(
                'w-4 h-4',
                article.isStarred
                  ? 'fill-yellow-500 text-yellow-500'
                  : 'text-gray-400'
              )}
            />
          </button>
          <button
            onClick={handleReadClick}
            className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
            title={article.isRead ? t('articleReader.markAsUnread') : t('articleReader.markAsRead')}
          >
            {article.isRead ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400">
                <circle cx="12" cy="12" r="10"/>
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-primary-600">
                <circle cx="12" cy="12" r="10"/>
                <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>
              </svg>
            )}
          </button>
        </div>
      </div>

      {menuPosition && (
        <ArticleContextMenu
          article={article}
          position={menuPosition}
          onClose={closeContextMenu}
          onToggleRead={onToggleRead}
          onToggleStar={onToggleStar}
        />
      )}
    </div>
  );
};
