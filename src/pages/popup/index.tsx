import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Rss, Settings, ExternalLink, RefreshCw, Download, ChevronDown, Check } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { db, getRecentUnreadArticles, recalcFeedUnreadCount, getSettings } from '@/lib/storage/db';
import type { Article } from '@/types';
import { formatRelativeTime } from '@/lib/utils';
import { updateUnreadBadge } from '@/lib/chrome/badge';
import { collectTorrents, downloadTorrent, sanitizeTorrentFilename } from '@/lib/chrome/torrent';
import '@/index.css';

const Popup: React.FC = () => {
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentUnread, setRecentUnread] = useState<Article[]>([]);
  const [feedTitles, setFeedTitles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [translatedTitles, setTranslatedTitles] = useState<Record<string, string>>({});
  // 每个条目独立的下载反馈状态，key 为 article.id
  const [downloadState, setDownloadState] = useState<Record<string, 'done' | 'error'>>({});
  // 多附件时的下拉展开状态
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  // 工具栏下载按钮的下拉与反馈
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const [toolbarFeedback, setToolbarFeedback] = useState<'none' | 'done' | null>(null);

  const loadData = async (showSpinner = false) => {
    if (showSpinner) {
      setLoading(true);
    }

    // 并行加载数据，减少等待时间
    const [feeds, articles] = await Promise.all([
      db.feeds.toArray(),
      getRecentUnreadArticles(10),
    ]);

    const titleArtifacts = await db.articleArtifacts
      .where('articleId')
      .anyOf(articles.map(article => article.id))
      .and(artifact => artifact.kind === 'title-translation' && artifact.status === 'completed')
      .toArray();
    setTranslatedTitles(Object.fromEntries(titleArtifacts.flatMap(artifact => {
      const data = artifact.data as { translatedTitle?: string } | undefined;
      return data?.translatedTitle ? [[artifact.articleId, data.translatedTitle]] : [];
    })));

    const map: Record<string, string> = {};
    feeds.forEach(feed => {
      map[feed.id] = feed.title || feed.url;
    });

    setFeedTitles(map);
    setUnreadCount(feeds.reduce((sum, feed) => sum + (feed.unreadCount || 0), 0));
    setRecentUnread(articles);
    setLoading(false);
  };

  useEffect(() => {
    loadData(true).catch(error => console.error('Failed to load popup data:', error));
    // Apply theme
    getSettings().then(s => {
      const isDark = s.theme === 'dark' ||
        (s.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', isDark);
    });
  }, []);

  const handleOpenMain = () => {
    chrome.tabs.create({ url: 'index.html' });
  };

  const handleOpenOptions = () => {
    chrome.runtime.openOptionsPage();
  };

  const handleRefreshAll = () => {
    setRefreshing(true);
    // 用户手动点刷新：忽略各 feed 的间隔，强制全部更新
    chrome.runtime.sendMessage({ type: 'UPDATE_ALL_FEEDS', force: true }, async () => {
      setRefreshing(false);
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError.message);
      }
      await loadData();
      await updateUnreadBadge();
    });
  };

  /** 下载某个附件，并给出可见反馈 */
  const handleDownloadEnclosure = async (
    article: Article,
    url: string,
    label?: string
  ) => {
    try {
      downloadTorrent(url, label || article.title);
      setDownloadState(prev => ({ ...prev, [article.id]: 'done' }));
      setToolbarFeedback('done');
      window.setTimeout(() => {
        setDownloadState(prev => {
          const next = { ...prev };
          delete next[article.id];
          return next;
        });
        setToolbarFeedback(null);
      }, 2000);

      // 下载成功后把该文章标为已读
      const timestamp = Date.now();
      await db.articles.update(article.id, { isRead: true, readAt: timestamp });
      await recalcFeedUnreadCount(article.feedId);
      setRecentUnread(prev => prev.filter(item => item.id !== article.id));
      setUnreadCount(prev => Math.max(0, prev - 1));
      await updateUnreadBadge();
    } catch (error) {
      console.error('下载附件失败:', error);
      setDownloadState(prev => ({ ...prev, [article.id]: 'error' }));
      window.setTimeout(() => {
        setDownloadState(prev => {
          const next = { ...prev };
          delete next[article.id];
          return next;
        });
      }, 3000);
    }
  };

  /** 点击条目上的下载按钮：单个直接下，多个展开下拉 */
  const handleArticleDownloadClick = (event: React.MouseEvent, article: Article) => {
    event.stopPropagation();
    const torrents = collectTorrents(article);
    if (torrents.length === 0) return;
    if (torrents.length === 1) {
      void handleDownloadEnclosure(article, torrents[0].url, torrents[0].title);
      return;
    }
    setOpenMenuId(prev => (prev === article.id ? null : article.id));
  };

  /** 工具栏「下载附件」：下载当前列表里所有可下载的种子 */
  const handleDownloadAll = (event: React.MouseEvent) => {
    event.stopPropagation();
    const withTorrents = recentUnread
      .map(article => ({ article, torrents: collectTorrents(article) }))
      .filter(entry => entry.torrents.length > 0);

    if (withTorrents.length === 0) {
      setToolbarFeedback('none');
      window.setTimeout(() => setToolbarFeedback(null), 2000);
      return;
    }

    // 单条且有单个附件 → 直接下载；否则展开下拉让用户选
    if (withTorrents.length === 1 && withTorrents[0].torrents.length === 1) {
      const { article, torrents } = withTorrents[0];
      void handleDownloadEnclosure(article, torrents[0].url, torrents[0].title);
      return;
    }

    setToolbarMenuOpen(open => !open);
  };

  const handleOpenArticle = async (article: Article) => {
    if (article.link) {
      chrome.tabs.create({ url: article.link });
    } else {
      handleOpenMain();
    }

    const timestamp = Date.now();
    await db.articles.update(article.id, {
      isRead: true,
      readAt: timestamp,
    });

    await recalcFeedUnreadCount(article.feedId);

    setRecentUnread(prev => prev.filter(item => item.id !== article.id));
    setUnreadCount(prev => Math.max(0, prev - 1));
    await updateUnreadBadge();
    await loadData();
  };

  return (
    <div className="flex h-full w-full flex-col gap-4 bg-white p-4 dark:bg-gray-900">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-600">
            <Rss className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">RSS 阅读器</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">轻松管理您的订阅</p>
          </div>
        </div>

        <span className="inline-flex items-center rounded-full bg-primary-100 px-3 py-1 text-xs font-semibold text-primary-700 dark:bg-primary-900/40 dark:text-primary-200">
          未读 {unreadCount}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          className="flex-1 justify-center gap-2"
          onClick={handleOpenMain}
        >
          <ExternalLink className="h-4 w-4" />
          主页
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="flex-1 justify-center gap-2"
          onClick={handleRefreshAll}
          disabled={refreshing}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          刷新
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="flex-1 justify-center gap-2"
          onClick={handleOpenOptions}
        >
          <Settings className="h-4 w-4" />
          设置
        </Button>

        <div className="relative flex-1">
          <Button
            variant="outline"
            size="sm"
            className={`w-full justify-center gap-1 ${
              toolbarFeedback === 'done' ? 'text-green-600' : ''
            }`}
            onClick={handleDownloadAll}
          >
            <Download className="h-4 w-4" />
            下载附件
            {recentUnread.some(a => collectTorrents(a).length > 1) && (
              <ChevronDown className="h-3 w-3" />
            )}
          </Button>

          {toolbarMenuOpen && (
            <div className="absolute right-0 top-full z-20 mt-1 max-h-64 min-w-[240px] overflow-y-auto rounded-md border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
              {recentUnread
                .map(article => ({ article, torrents: collectTorrents(article) }))
                .filter(entry => entry.torrents.length > 0)
                .map(({ article, torrents }) =>
                  torrents.map(enclosure => (
                    <button
                      key={`${article.id}-${enclosure.url}`}
                      onClick={() => {
                        setToolbarMenuOpen(false);
                        void handleDownloadEnclosure(article, enclosure.url, enclosure.title);
                      }}
                      className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-gray-100 dark:hover:bg-gray-700"
                    >
                      <Download className="mt-0.5 h-3 w-3 flex-shrink-0 text-gray-400" />
                      <span className="flex-1 break-all">
                        {translatedTitles[article.id] || article.title || '未命名文章'}
                      </span>
                    </button>
                  ))
                )}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-950">
        <div className="border-b border-gray-200 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:border-gray-700 dark:text-gray-400">
          最近未读
        </div>
        <div className="flex-1 overflow-y-auto p-2 min-h-0">
          {loading ? (
            <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
              正在加载...
            </p>
          ) : recentUnread.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
              没有新的未读内容
            </p>
          ) : (
            <div className="space-y-2">
              {recentUnread.map(article => {
                const torrents = collectTorrents(article);
                const state = downloadState[article.id];
                const hasTorrent = torrents.length > 0;
                return (
                  <div key={article.id} className="relative">
                    <button
                      className="w-full rounded-lg border border-transparent px-3 py-2 pr-10 text-left transition hover:border-primary-200 hover:bg-primary-50/60 dark:hover:border-primary-700 dark:hover:bg-primary-900/20"
                      onClick={() => handleOpenArticle(article)}
                    >
                      <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span className="truncate font-semibold text-gray-700 dark:text-gray-300">
                          {feedTitles[article.feedId] || '订阅源'}
                        </span>
                        <span>{formatRelativeTime(article.pubDate)}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-medium text-gray-900 dark:text-gray-100">
                        {translatedTitles[article.id] || article.title || '未命名文章'}
                      </p>
                    </button>

                    {hasTorrent && (
                      <button
                        title={state === 'done' ? '已开始下载' : state === 'error' ? '下载失败' : '下载附件'}
                        onClick={event => handleArticleDownloadClick(event, article)}
                        className={`absolute right-1.5 top-1.5 rounded p-1 transition ${
                          state === 'done'
                            ? 'text-green-600'
                            : state === 'error'
                              ? 'text-red-600'
                              : 'text-gray-400 hover:bg-gray-200 hover:text-primary-600 dark:hover:bg-gray-700'
                        }`}
                      >
                        {state === 'done' ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                      </button>
                    )}

                    {openMenuId === article.id && torrents.length > 1 && (
                      <div className="absolute right-1 top-8 z-10 min-w-[200px] rounded-md border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
                        {torrents.map(enclosure => (
                          <button
                            key={enclosure.url}
                            onClick={event => {
                              event.stopPropagation();
                              setOpenMenuId(null);
                              void handleDownloadEnclosure(
                                article,
                                enclosure.url,
                                enclosure.title
                              );
                            }}
                            className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-gray-100 dark:hover:bg-gray-700"
                          >
                            <Download className="mt-0.5 h-3 w-3 flex-shrink-0 text-gray-400" />
                            <span className="flex-1 break-all">
                              {enclosure.title || sanitizeTorrentFilename(article.title)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>
);
