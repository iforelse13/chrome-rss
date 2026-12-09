import Dexie, { Table, type Transaction } from 'dexie';
import {
  POPUP_RECENT_SCAN_ARTICLES,
  POPUP_RECENT_TIME_WINDOW_DAYS,
  filterPopupUnreadCandidates,
  type PopupUnreadMode,
} from './popup-unread';
import {
  getArticleExactKey,
  groupExactDuplicateArticles,
  isExactDuplicate,
} from '@/lib/utils/article-identity';

export {
  POPUP_RECENT_SCAN_ARTICLES,
  POPUP_RECENT_TIME_WINDOW_DAYS,
  type PopupUnreadMode,
} from './popup-unread';
import type {
  Feed,
  Article,
  Folder,
  FeedFilter,
  Settings,
  Digest,
  ArticleDocument,
  ArticleArtifact,
  ArticleProcessingJob,
  AIProviderSettings,
} from '@/types';

export class RSSDatabase extends Dexie {
  feeds!: Table<Feed, string>;
  articles!: Table<Article, string>;
  folders!: Table<Folder, string>;
  filters!: Table<FeedFilter, string>;
  settings!: Table<Settings, number>;
  digests!: Table<Digest, string>;
  articleDocuments!: Table<ArticleDocument, string>;
  articleArtifacts!: Table<ArticleArtifact, string>;
  processingJobs!: Table<ArticleProcessingJob, string>;


  constructor() {
    super('RSSReaderDB');

    this.version(1).stores({
      feeds: 'id, url, folderId, lastFetchTime, unreadCount',
      articles: 'id, feedId, pubDate, isRead, isStarred, [feedId+isRead], [feedId+pubDate]',
      folders: 'id, parentId, order',
      filters: 'id, feedId, enabled',
      settings: '++id',
    });

    this.version(2).stores({
      articles: 'id, feedId, pubDate, isRead, isStarred, [feedId+isRead], [feedId+pubDate], [isStarred+starredAt]',
    });

    const upgradeSettings = async (transaction: Transaction) => {
      const settings = transaction.table('settings');
      for (const row of await settings.toArray()) {
        await settings.update(row.id, normalizeSettings(row));
      }
    };
    this.version(3).stores({}).upgrade(upgradeSettings);
    this.version(4).stores({ digests: 'id, date, generatedAt' }).upgrade(upgradeSettings);
    for (const version of [5, 6, 7]) {
      this.version(version).stores({}).upgrade(upgradeSettings);
    }
    this.version(8).stores({
      articleDocuments: 'articleId, contentHash, updatedAt',
      articleArtifacts: 'id, articleId, kind, status, updatedAt, [articleId+kind]',
      processingJobs: 'id, articleId, type, status, updatedAt, [status+updatedAt]',
    }).upgrade(upgradeSettings);
    this.version(9).stores({}).upgrade(upgradeSettings);
  }
}

export const db = new RSSDatabase();

const defaultSettings = {
  language: 'zh' as const,
  theme: 'auto' as const,
  // 与调度心跳（5 分钟）对齐：默认间隔不再比心跳还稀疏
  defaultUpdateInterval: 5,
  enableNotifications: true,
  maxArticlesPerFeed: 500,
  articleRetentionDays: 365,
  openLinksInNewTab: true,
  // 默认关闭：滚动即已读容易造成「还没看就被标掉」，交给用户主动开启
  markAsReadOnScroll: false,
  removeScrollReadInUnreadMode: false,
  fontSize: 'small' as const,
  fontFamily: 'system-ui',
  contentWidth: 'xwide' as const,
  compactView: false,
  showFeedIcons: true,
  enableKeyboardShortcuts: true,
  defaultArticleFilter: 'unread' as const,
  enableTranslation: false,
  translationProvider: 'google' as const,
  translationTargetLanguage: 'zh-CN',
  translationSourceLanguage: '',
  translationAutoFetch: false,
  aiAutoTranslateTitles: false,
  aiTitleTranslationBatchLimit: 40,
  bodyTranslationProvider: 'ai' as const,
  defaultTranslationView: 'original' as const,
  enableAI: false,
  // 默认关闭：简报依赖 AI，且不是所有用户都需要
  enableDailyDigest: false,
  // 实验功能：默认保持原有的右对齐视觉效果
  centerUnreadBadges: false,
  aiApiEndpoint: 'https://api.openai.com/v1',
  aiApiKey: '',
  aiModel: 'gpt-4o-2024-11-20',
  aiPrimaryProviderId: 'primary',
  aiPrimaryProviderName: '主服务商',
  aiFallbackProviders: [] as AIProviderSettings[],
  aiAutoSummarize: false,
  aiAttentionAnalysisEnabled: true,
  aiAutoAnalyzeOnOpen: false,
  showAttentionHighlights: true,
  showArticleQuality: true,
  // 默认关闭：RSS 自带内容通常已经完整，抓取详情页反而可能丢内容
  autoFetchFullContent: false,
  showFetchFullContentButton: false,
  // 默认开启：悬停看最近更新时间是纯读取操作，没有副作用
  showFeedUpdateTime: true,
  articleTitleLines: 3 as const,
  articleExcerptLines: 1 as const,
  popupUnreadMode: 'all' as const,
  popupRecentCount: POPUP_RECENT_SCAN_ARTICLES,
  popupRecentDays: POPUP_RECENT_TIME_WINDOW_DAYS,
};

function normalizeProviderId(value: unknown, fallback: string, usedIds: Set<string>): string {
  const base = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  let id = base;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(id);
  return id;
}

export function normalizeAIProviderSettings(
  providers: unknown,
  primaryId = 'primary'
): AIProviderSettings[] {
  if (!Array.isArray(providers)) return [];
  const usedIds = new Set([primaryId]);
  return providers.flatMap((provider, index) => {
    if (!provider || typeof provider !== 'object' || Array.isArray(provider)) return [];
    const candidate = provider as Partial<AIProviderSettings>;
    const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
    const endpoint = typeof candidate.endpoint === 'string' ? candidate.endpoint.trim() : '';
    const apiKey = typeof candidate.apiKey === 'string' ? candidate.apiKey.trim() : '';
    const model = typeof candidate.model === 'string' ? candidate.model.trim() : '';
    if (!name || !endpoint || !apiKey || !model) return [];
    return [{
      id: normalizeProviderId(candidate.id, `fallback-${index + 1}`, usedIds),
      name,
      endpoint,
      apiKey,
      model,
      enabled: candidate.enabled !== false,
    }];
  });
}

export function normalizeSettings(partial: Partial<Settings>): Settings {
  const primaryId = typeof partial.aiPrimaryProviderId === 'string' && partial.aiPrimaryProviderId.trim()
    ? partial.aiPrimaryProviderId.trim()
    : defaultSettings.aiPrimaryProviderId;
  return {
    ...defaultSettings,
    ...partial,
    // 弹窗未读模式只接受两个合法值，脏数据回退到默认（我的未读）
    popupUnreadMode:
      partial.popupUnreadMode === 'all' ||
      partial.popupUnreadMode === 'time' ||
      partial.popupUnreadMode === 'count'
        ? partial.popupUnreadMode
        : defaultSettings.popupUnreadMode,
    popupRecentCount:
      typeof partial.popupRecentCount === 'number' &&
      Number.isFinite(partial.popupRecentCount) &&
      partial.popupRecentCount > 0
        ? Math.round(partial.popupRecentCount)
        : defaultSettings.popupRecentCount,
    popupRecentDays:
      typeof partial.popupRecentDays === 'number' &&
      Number.isFinite(partial.popupRecentDays) &&
      partial.popupRecentDays > 0
        ? Math.round(partial.popupRecentDays)
        : defaultSettings.popupRecentDays,
    // 全局默认间隔：0/负数/NaN 视为「未设置」，回退到内置默认，
    // 否则后台调度会把所有 feed 都当成永远到期或永远不到期
    defaultUpdateInterval: isPositiveInterval(partial.defaultUpdateInterval)
      ? partial.defaultUpdateInterval
      : defaultSettings.defaultUpdateInterval,
    aiApiEndpoint: typeof partial.aiApiEndpoint === 'string'
      ? partial.aiApiEndpoint.trim()
      : defaultSettings.aiApiEndpoint,
    aiApiKey: typeof partial.aiApiKey === 'string' ? partial.aiApiKey.trim() : '',
    aiModel: typeof partial.aiModel === 'string' ? partial.aiModel.trim() : defaultSettings.aiModel,
    aiPrimaryProviderId: primaryId,
    aiPrimaryProviderName: typeof partial.aiPrimaryProviderName === 'string' && partial.aiPrimaryProviderName.trim()
      ? partial.aiPrimaryProviderName.trim()
      : defaultSettings.aiPrimaryProviderName,
    aiFallbackProviders: normalizeAIProviderSettings(partial.aiFallbackProviders, primaryId),
  };
}

function isPositiveInterval(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

// Initialize default settings
export async function initializeSettings(): Promise<void> {
  const count = await db.settings.count();
  if (count === 0) {
    await db.settings.add({ ...defaultSettings });
  }
}

// Feed operations
export async function addFeed(feed: Omit<Feed, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const now = Date.now();
  const id = crypto.randomUUID();
  await db.feeds.add({
    ...feed,
    sortOrder: feed.sortOrder ?? now,
    id,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function updateFeed(id: string, updates: Partial<Feed>): Promise<void> {
  await db.feeds.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function updateFeedSortOrders(
  orders: { id: string; sortOrder: number }[]
): Promise<void> {
  await db.transaction('rw', db.feeds, async () => {
    for (const { id, sortOrder } of orders) {
      await db.feeds.update(id, {
        sortOrder,
        updatedAt: Date.now(),
      });
    }
  });
}

// `isPinned` is a non-indexed field, so flipping it needs no schema version bump.
export async function toggleFeedPin(feedId: string): Promise<void> {
  const feed = await db.feeds.get(feedId);
  if (feed) {
    await db.feeds.update(feedId, {
      isPinned: !feed.isPinned,
      updatedAt: Date.now(),
    });
  }
}

export async function deleteFeed(id: string): Promise<void> {
  const articleIds = await db.articles.where('feedId').equals(id).primaryKeys();
  await db.transaction(
    'rw',
    [db.feeds, db.articles, db.articleDocuments, db.articleArtifacts, db.processingJobs],
    async () => {
      await db.feeds.delete(id);
      await db.articles.where('feedId').equals(id).delete();
      if (articleIds.length > 0) {
        await db.articleDocuments.where('articleId').anyOf(articleIds).delete();
        await db.articleArtifacts.where('articleId').anyOf(articleIds).delete();
        await db.processingJobs.where('articleId').anyOf(articleIds).delete();
      }
    }
  );
}

export async function getFeedByUrl(url: string): Promise<Feed | undefined> {
  return await db.feeds.where('url').equals(url).first();
}

export async function getAllFeeds(): Promise<Feed[]> {
  return await db.feeds.toArray();
}

export async function getFeedsByFolder(folderId?: string): Promise<Feed[]> {
  if (folderId === undefined) {
    return db.feeds.filter(feed => feed.folderId == null).toArray();
  }
  return await db.feeds.where('folderId').equals(folderId).toArray();
}

/** 返回文件夹及其所有子文件夹里的订阅源。 */
export async function getFeedsByFolderTree(folderId: string): Promise<Feed[]> {
  const folders = await db.folders.toArray();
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
  return db.feeds.filter(feed => !!feed.folderId && folderIds.has(feed.folderId)).toArray();
}

// Article operations
export async function addArticles(
  articles: Omit<Article, 'id' | 'createdAt'>[]
): Promise<Article[]> {
  if (articles.length === 0) return [];

  const now = Date.now();
  const pubDates = [...new Set(articles.map(article => article.pubDate))];
  const existing = pubDates.length
    ? await db.articles.where('pubDate').anyOf(pubDates).toArray()
    : [];

  // 如果同一篇完全相同的文章已经在别的订阅源里被读过，新出现的副本直接
  // 以已读状态入库，避免“读过一次，换个源又冒出来一条未读”。
  const readKeys = new Set(
    existing
      .filter(article => article.isRead)
      .map(article => getArticleExactKey(article))
  );
  for (const article of articles) {
    if (article.isRead) readKeys.add(getArticleExactKey(article));
  }

  const rows: Article[] = articles.map(article => {
    const forceRead = !article.isRead && readKeys.has(getArticleExactKey(article));
    return {
      ...article,
      id: crypto.randomUUID(),
      createdAt: now,
      isRead: article.isRead || forceRead,
      readAt: article.readAt ?? (forceRead ? now : undefined),
    };
  });
  await db.articles.bulkAdd(rows);
  return rows;
}

export async function saveArticleDocument(document: ArticleDocument): Promise<void> {
  const existing = await db.articleDocuments.get(document.articleId);
  await db.articleDocuments.put({
    ...document,
    createdAt: existing?.createdAt ?? document.createdAt,
    updatedAt: Date.now(),
  });
}

export async function getArticleArtifacts(articleId: string): Promise<ArticleArtifact[]> {
  return db.articleArtifacts.where('articleId').equals(articleId).toArray();
}

/** 返回与给定文章标题、发布时间、正文完全相同的所有文章（含自己） */
export async function getExactDuplicateArticles(article: Article): Promise<Article[]> {
  const candidates = await db.articles.where('pubDate').equals(article.pubDate).toArray();
  return candidates.filter(candidate => isExactDuplicate(candidate, article));
}

/** 收藏/取消收藏时，把所有完全相同的副本一起改掉，列表里的星标才不会“点不动” */
export async function updateArticleStarStatus(
  articleId: string,
  isStarred: boolean
): Promise<Article[]> {
  const article = await db.articles.get(articleId);
  if (!article) return [];
  const duplicates = await getExactDuplicateArticles(article);
  const starredAt = isStarred ? Date.now() : undefined;
  await db.articles.bulkUpdate(
    duplicates.map(candidate => ({
      key: candidate.id,
      changes: { isStarred, starredAt },
    }))
  );
  return duplicates.map(candidate => ({ ...candidate, isStarred, starredAt }));
}

/** 按「标题 + 发布时间 + 正文」去掉完全重复后的未读数 */
export async function getUniqueUnreadCount(): Promise<number> {
  const unread = await db.articles.filter(article => !article.isRead).toArray();
  return new Set(unread.map(article => getArticleExactKey(article))).size;
}

export async function markArticleAsRead(id: string, isRead = true) {
  const article = await db.articles.get(id);
  if (!article) return;

  const feedCounts = await bulkUpdateArticlesReadStatus([article], isRead);
  return {
    feedId: article.feedId,
    readAt: isRead ? Date.now() : undefined,
    unreadCount: feedCounts.get(article.feedId) ?? 0,
    feedCounts,
  };
}

export async function recalcFeedUnreadCount(feedId: string): Promise<number> {
  return db.transaction('rw', db.feeds, db.articles, async () => {
    const unreadCount = await db.articles.where('feedId').equals(feedId)
      .and(article => article.isRead === false).count();
    await db.feeds.update(feedId, { unreadCount });
    return unreadCount;
  });
}

export async function recalcAllFeedUnreadCounts(): Promise<void> {
  const feeds = await db.feeds.toArray();
  await Promise.all(feeds.map(feed => recalcFeedUnreadCount(feed.id)));
}

export async function bulkUpdateArticlesReadStatus(
  articles: Article[],
  isRead: boolean
): Promise<Map<string, number>> {
  return db.transaction('rw', db.articles, db.feeds, async () => {
    // 把与传入文章完全相同的其他副本一起纳入更新：用户从任意一个订阅源
    // 读了这篇文章，其他源里的同一篇也应立刻变成已读/未读。
    const expanded = new Map<string, Article>();
    if (articles.length > 0) {
      const pubDates = [...new Set(articles.map(article => article.pubDate))];
      const candidates = await db.articles.where('pubDate').anyOf(pubDates).toArray();
      const byDate = new Map<number, Article[]>();
      for (const candidate of candidates) {
        const list = byDate.get(candidate.pubDate) ?? [];
        list.push(candidate);
        byDate.set(candidate.pubDate, list);
      }
      for (const article of articles) {
        expanded.set(article.id, article);
        for (const candidate of byDate.get(article.pubDate) ?? []) {
          if (isExactDuplicate(candidate, article)) {
            expanded.set(candidate.id, candidate);
          }
        }
      }
    }

    const ids = [...expanded.keys()];
    const stored = await db.articles.bulkGet(ids);
    const feedIds = new Set<string>();
    const readAt = isRead ? Date.now() : undefined;
    const updates = stored.flatMap(article => {
      if (!article) return [];
      feedIds.add(article.feedId);
      return article.isRead === isRead ? [] : [{ key: article.id, changes: { isRead, readAt } }];
    });
    await db.articles.bulkUpdate(updates);
    const counts = new Map<string, number>();
    for (const feedId of feedIds) counts.set(feedId, await recalcFeedUnreadCount(feedId));
    return counts;
  });
}

export async function getArticlesByFeed(
  feedId: string,
  options?: { limit?: number; offset?: number; unreadOnly?: boolean }
): Promise<Article[]> {
  let collection;

  if (options?.unreadOnly) {
    collection = db.articles
      .where('feedId').equals(feedId)
      .and(article => article.isRead === false);
  } else {
    collection = db.articles.where('feedId').equals(feedId);
  }

  const articles = await collection.reverse().sortBy('pubDate');

  if (options?.limit) {
    const start = options.offset || 0;
    return articles.slice(start, start + options.limit);
  }

  return articles;
}

/** Returns articles from multiple feeds, merged and sorted by pubDate desc (or starredAt when starredOnly). */
export async function getArticlesByFeedIds(
  feedIds: string[],
  options?: { unreadOnly?: boolean; starredOnly?: boolean }
): Promise<Article[]> {
  if (feedIds.length === 0) return [];

  let collection = db.articles.where('feedId').anyOf(feedIds);
  if (options?.unreadOnly) {
    collection = collection.and(article => article.isRead === false);
  }
  if (options?.starredOnly) {
    collection = collection.and(article => article.isStarred === true);
    const articles = await collection.reverse().sortBy('starredAt');
    return articles;
  }
  return collection.reverse().sortBy('pubDate');
}

export async function getStarredArticles(): Promise<Article[]> {
  return await db.articles
    .filter(article => article.isStarred === true)
    .reverse()
    .sortBy('starredAt');
}

/**
 * 每个订阅源最新一篇文章的发布时间。
 *
 * 用 [feedId+pubDate] 复合索引逐个源取最后一条，而不是把全部文章读进内存
 * 再分组 —— 库里有几十万篇文章时，后者会直接把标签页卡死。
 */
export async function getLatestArticleTimes(): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  const feedIds = (await db.feeds.toArray()).map(feed => feed.id);

  for (const feedId of feedIds) {
    const latest = await db.articles
      .where('[feedId+pubDate]')
      .between([feedId, Dexie.minKey], [feedId, Dexie.maxKey])
      .last();
    if (latest) result.set(feedId, latest.pubDate);
  }

  return result;
}

export async function searchArticles(query: string): Promise<Article[]> {
  const lowerQuery = query.toLowerCase();
  return await db.articles
    .filter(article => {
      const title = article.title.toLowerCase();
      const desc = article.description?.toLowerCase() || '';
      const cont = article.content?.toLowerCase() || '';
      return title.includes(lowerQuery) || desc.includes(lowerQuery) || cont.includes(lowerQuery);
    })
    .reverse()
    .sortBy('pubDate');
}

/**
 * 取弹窗要展示的未读文章。
 *
 * 三种范围模式见 popup-unread.ts 的类型说明。取数策略：
 * - time：借助 pubDate 索引只查窗口内的记录，不必全表扫描
 * - all / count：沿 pubDate 倒序游标逐条过滤未读，取够即停
 *
 * 采用 cursor + filter 而不是先 toArray() 再筛，大库下内存占用更低；
 * filter 在游标上逐条执行，不会像「先 limit 再筛」那样把未读漏掉。
 *
 * 说明：count 模式若「最近 N 篇恰好都已读」会返回空列表，与顶部未读总数
 * 不一致，这是模式自身的定义行为；需要一条不漏时用 all。
 */
export async function getPopupUnreadArticles(
  limit: number,
  mode: PopupUnreadMode = 'all',
  recentCount = POPUP_RECENT_SCAN_ARTICLES,
  recentDays = POPUP_RECENT_TIME_WINDOW_DAYS
): Promise<Article[]> {
  if (limit <= 0) return [];

  const now = Date.now();

  if (mode === 'time') {
    const cutoff = now - recentDays * 24 * 60 * 60 * 1000;
    const windowed = await db.articles
      .where('pubDate')
      .aboveOrEqual(cutoff)
      .toArray();
    const filtered = filterPopupUnreadCandidates(windowed, 'time', now, recentCount, recentDays);
    return groupExactDuplicateArticles(filtered).slice(0, limit);
  }

  if (mode === 'count') {
    // 只扫最近 N 篇，因此需要先按时间取这批再筛未读
    const recent = await db.articles.orderBy('pubDate').reverse().limit(recentCount).toArray();
    const filtered = filterPopupUnreadCandidates(recent, 'count', now, recentCount);
    return groupExactDuplicateArticles(filtered).slice(0, limit);
  }

  // all：全部未读，取够 limit 即停
  const unread = await db.articles
    .orderBy('pubDate')
    .reverse()
    .filter(article => article.isRead === false)
    .limit(limit)
    .toArray();
  return groupExactDuplicateArticles(unread).slice(0, limit);
}

/**
 * 兼容别名：等价于「全部未读」模式的弹窗查询。
 *
 * 上游原本导出 getRecentUnreadArticles，本分支为支持三种范围模式改名为
 * getPopupUnreadArticles；保留此别名避免调用方与既有测试失效。
 */
export function getRecentUnreadArticles(limit: number): Promise<Article[]> {
  return getPopupUnreadArticles(limit, 'all');
}

export async function deleteOldArticles(retentionDays: number): Promise<number> {
  const cutoffDate = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  return await db.articles
    .where('pubDate')
    .below(cutoffDate)
    .and(article => !article.isStarred)
    .delete();
}

// Folder operations
export async function addFolder(folder: Omit<Folder, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const now = Date.now();
  const id = crypto.randomUUID();
  // 同级的末尾序号：按父级分别统计，嵌套文件夹才不会被算错位
  const siblings = await db.folders
    .filter(f => (f.parentId ?? undefined) === (folder.parentId ?? undefined))
    .count();
  await db.folders.add({
    ...folder,
    // 保留调用方传入的 parentId：原来这里写死 undefined 会覆盖它，
    // 导致递归导入多级 OPML 时所有子文件夹都被压到顶层
    parentId: folder.parentId ?? undefined,
    order: folder.order ?? siblings,
    isExpanded: folder.isExpanded ?? true,
    id,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function updateFolder(id: string, updates: Partial<Folder>): Promise<void> {
  await db.folders.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deleteFolder(id: string): Promise<void> {
  await db.folders.delete(id);
  // Move feeds in this folder to root
  await db.feeds.where('folderId').equals(id).modify({ folderId: undefined });
}

/**
 * Returns every folder, including nested ones, ordered by order.
 *
 * The sidebar builds its folder tree from this list: filtering out folders
 * with a parentId here makes nested folders vanish from the whole UI.
 */
export async function getAllFolders(): Promise<Folder[]> {
  const all = await db.folders.toArray();
  return all.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** Returns only root folders (parentId undefined), ordered by order. */
export async function getRootFolders(): Promise<Folder[]> {
  const all = await getAllFolders();
  return all.filter(f => f.parentId == null || f.parentId === undefined);
}

/** Moves a feed to a folder (or root when folderId is undefined), recalculates sortOrder. */
export async function moveFeedToFolder(
  feedId: string,
  folderId?: string
): Promise<void> {
  const feed = await db.feeds.get(feedId);
  if (!feed) return;

  await db.feeds.update(feedId, {
    folderId: folderId ?? undefined,
    updatedAt: Date.now(),
  });

  const feedsInTarget = await getFeedsByFolder(folderId);
  const sorted = [...feedsInTarget].sort(
    (a, b) => (a.sortOrder ?? a.createdAt) - (b.sortOrder ?? b.createdAt)
  );

  const updates = sorted.map((f, i) => ({
    id: f.id,
    sortOrder: i + 1,
  }));
  await updateFeedSortOrders(updates);
}

/** Reorders root folders by the given id array. */
export async function reorderFolders(orderedIds: string[]): Promise<void> {
  await db.transaction('rw', db.folders, async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.folders.update(orderedIds[i], {
        order: i,
        updatedAt: Date.now(),
      });
    }
  });
}

// Settings operations
export async function getSettings(): Promise<Settings> {
  const settings = await db.settings.toArray();
  if (settings.length === 0) {
    await initializeSettings();
    return (await db.settings.toArray())[0];
  }
  return normalizeSettings(settings[0]);
}

export async function updateSettings(updates: Partial<Settings>): Promise<void> {
  const settings = await db.settings.toArray();
  if (settings.length > 0) {
    const current = settings[0];
    const normalized = normalizeSettings({ ...current, ...updates });
    await db.settings.put({ ...normalized, id: (current as Settings & { id: number }).id } as Settings & { id: number });
  }
}

// Filter operations
export async function getFilters(): Promise<FeedFilter[]> {
  return db.filters.toArray();
}

export async function getEnabledFiltersByFeedId(feedId: string): Promise<FeedFilter[]> {
  const all = await db.filters.toArray();
  return all.filter(f => f.enabled && (f.feedId === undefined || f.feedId === feedId));
}

export async function addFilter(filter: Omit<FeedFilter, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.filters.add({ ...filter, id, createdAt: now, updatedAt: now });
  return id;
}

export async function updateFilter(id: string, updates: Partial<FeedFilter>): Promise<void> {
  await db.filters.update(id, { ...updates, updatedAt: Date.now() });
}

export async function deleteFilter(id: string): Promise<void> {
  await db.filters.delete(id);
}

// Digest operations
export async function addDigest(digest: Omit<Digest, 'id' | 'createdAt'>): Promise<string> {
  const id = crypto.randomUUID();
  await db.digests.add({
    ...digest,
    id,
    createdAt: Date.now(),
  });
  return id;
}

export async function getDigestByDate(date: string): Promise<Digest | undefined> {
  return await db.digests.where('date').equals(date).first();
}
