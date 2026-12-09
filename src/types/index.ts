// Core data types

export interface Feed {
  id: string;
  url: string;
  title: string;
  description?: string;
  link?: string;
  favicon?: string;
  folderId?: string;
  sortOrder?: number;
  updateInterval: number; // in minutes; 0 或负数表示使用全局默认（settings.defaultUpdateInterval）
  lastFetchTime: number;
  lastFetchStatus: 'success' | 'error' | 'pending';
  lastFetchError?: string;
  unreadCount: number;
  fullContentFetch?: boolean;
  /** 上次抓取返回的 ETag，用于发 If-None-Match 做条件请求，避免全量重复下载 */
  etag?: string;
  /** 上次抓取返回的 Last-Modified（原样保存 HTTP 时间串），用于发 If-Modified-Since */
  lastModified?: string;
  /** 是否在侧栏置顶显示 */
  isPinned?: boolean;
  /** 侧栏条目的自定义底色 */
  color?: string;
  /** 侧栏条目的自定义文字颜色；未设置时根据底色自动计算 */
  textColor?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ArticleSummary {
  text: string;
  tags: string[];
  model: string;
  aiProviderId?: string;
  aiProviderName?: string;
  generatedAt: number;
}

export type ArticleContentSource = 'fullContent' | 'content' | 'description';
export type ArticleBlockType =
  | 'heading'
  | 'paragraph'
  | 'list-item'
  | 'blockquote'
  | 'code'
  | 'caption'
  | 'table-cell';

export interface ArticleDocumentBlock {
  id: string;
  type: ArticleBlockType;
  text: string;
  html: string;
  order: number;
}

export interface ArticleCompleteness {
  level: 'high' | 'medium' | 'low';
  reasons: string[];
  imageCount: number;
  restoredImageCount: number;
}

export interface ArticleDocument {
  articleId: string;
  source: ArticleContentSource;
  canonicalHtml: string;
  blocks: ArticleDocumentBlock[];
  contentHash: string;
  pipelineVersion: number;
  textLength: number;
  completeness: ArticleCompleteness;
  createdAt: number;
  updatedAt: number;
}

export interface TitleTranslationData {
  originalTitle: string;
  translatedTitle: string;
  detectedLanguage?: string;
}

export interface TranslatedArticleBlock {
  blockId: string;
  translatedText: string;
}

export interface BodyTranslationData {
  originalTitle: string;
  translatedTitle: string;
  detectedSourceLanguage?: string;
  blocks: TranslatedArticleBlock[];
  completedBlockIds: string[];
  totalBlocks: number;
}

export interface AttentionHighlight {
  id: string;
  blockId: string;
  quote: string;
  importance: 'high' | 'medium' | 'low';
  category: 'conclusion' | 'evidence' | 'action';
  explanation: string;
}

export interface AttentionAnalysisData {
  overview: string;
  tags: string[];
  highlights: AttentionHighlight[];
  quality: {
    level: 'high' | 'medium' | 'low';
    evidenceDensity: 'high' | 'medium' | 'low';
    reasons: string[];
  };
  readingGuide: {
    estimatedMinutes: number;
    priorityBlockIds: string[];
    skippableBlockIds: string[];
  };
}

export type ArticleArtifactKind =
  | 'title-translation'
  | 'body-translation'
  | 'attention-analysis';

export interface ArticleArtifact {
  id: string;
  articleId: string;
  kind: ArticleArtifactKind;
  contentHash?: string;
  titleHash?: string;
  targetLanguage?: string;
  provider: 'ai' | 'google';
  model: string;
  aiProviderId?: string;
  aiProviderName?: string;
  promptVersion: number;
  status: 'pending' | 'running' | 'partial' | 'completed' | 'failed';
  data?: TitleTranslationData | BodyTranslationData | AttentionAnalysisData;
  generatedAt?: number;
  updatedAt: number;
  error?: string;
}

export type ArticleProcessingJobType =
  | 'translate-title'
  | 'translate-body'
  | 'analyze-attention'
  | 'score-relevance';

export interface ArticleProcessingJob {
  id: string;
  articleId: string;
  type: ArticleProcessingJobType;
  artifactId: string;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  contentHash?: string;
  targetLanguage?: string;
  provider?: 'ai' | 'google';
  aiProviderId?: string;
  aiProviderName?: string;
  model?: string;
  runId?: string;
  nextChunkIndex: number;
  totalChunks: number;
  retryCount: number;
  createdAt: number;
  updatedAt: number;
  lastError?: string;
}

export interface Article {
  id: string;
  feedId: string;
  title: string;
  link: string;
  description?: string;
  content?: string;
  author?: string;
  pubDate: number;
  guid: string;
  isRead: boolean;
  isStarred: boolean;
  readAt?: number;
  starredAt?: number;
  translations?: Record<string, ArticleTranslation>;
  summary?: ArticleSummary;
  createdAt: number;
  fullContent?: string;
  /** 种子等附件（来自 RSS enclosure，或从 .torrent 链接推断） */
  enclosures?: FeedEnclosure[];
  /** 磁力链接，已去重；无则为空数组 */
  magnets?: string[];
  seeders?: number;
  leechers?: number;
  infoHash?: string;
  category?: string;
  size?: string;
}

export interface Digest {
  id: string;
  date: string;
  items: DigestItem[];
  model: string;
  aiProviderId?: string;
  aiProviderName?: string;
  generatedAt: number;
  fullContent?: string;
  createdAt: number;
}

export interface DigestItem {
  articleId: string;
  title: string;
  summary: string;
  feedTitle: string;
  feedId: string;
  importance: 'high' | 'medium' | 'low';
  link: string;
}

export interface ArticleTranslation {
  contentHtml: string;
  translatedAt: number;
  provider: 'google';
}

export interface Folder {
  id: string;
  name: string;
  parentId?: string;
  order: number;
  isExpanded: boolean;
  /** 侧栏条目的自定义底色 */
  color?: string;
  /** 侧栏条目的自定义文字颜色；未设置时根据底色自动计算 */
  textColor?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FeedFilter {
  id: string;
  feedId?: string; // if undefined, applies globally
  name: string;
  enabled: boolean;
  conditionOperator: 'AND' | 'OR';
  conditions: FilterCondition[];
  actions: FilterAction[];
  createdAt: number;
  updatedAt: number;
}

export interface FilterCondition {
  id: string;
  field: 'title' | 'content' | 'author' | 'url';
  operator: 'contains' | 'not_contains' | 'equals' | 'matches';
  value: string;
  isRegex: boolean;
}

export interface FilterAction {
  type: 'mark-read' | 'star' | 'delete' | 'add-tag';
  value?: string; // for add-tag, the tag name
}

export interface AIProviderSettings {
  id: string;
  name: string;
  endpoint: string;
  apiKey: string;
  model: string;
  enabled: boolean;
}

export interface Settings {
  language: 'zh' | 'en';
  theme: 'light' | 'dark' | 'auto';
  defaultUpdateInterval: number;
  enableNotifications: boolean;
  maxArticlesPerFeed: number;
  articleRetentionDays: number;
  openLinksInNewTab: boolean;
  markAsReadOnScroll: boolean;
  removeScrollReadInUnreadMode: boolean;
  fontSize: 'small' | 'medium' | 'large' | 'xlarge';
  fontFamily: string;
  contentWidth: 'narrow' | 'standard' | 'wide' | 'xwide';
  compactView: boolean;
  showFeedIcons: boolean;
  enableKeyboardShortcuts: boolean;
  defaultArticleFilter: 'all' | 'unread' | 'starred';
  enableTranslation: boolean;
  translationProvider: 'google';
  translationTargetLanguage: string;
  translationSourceLanguage?: string;
  translationAutoFetch: boolean;
  aiAutoTranslateTitles: boolean;
  aiTitleTranslationBatchLimit: number;
  bodyTranslationProvider: 'ai' | 'google';
  defaultTranslationView: 'original' | 'translated' | 'bilingual';
  enableAI: boolean;
  /** 是否在首页/侧栏显示「今日简报」入口，默认关闭 */
  enableDailyDigest: boolean;
  /** 实验功能：侧栏未读数字是否使用固定居中列对齐 */
  centerUnreadBadges: boolean;
  aiApiEndpoint: string;
  aiApiKey: string;
  aiModel: string;
  aiPrimaryProviderId: string;
  aiPrimaryProviderName: string;
  aiFallbackProviders: AIProviderSettings[];
  aiAutoSummarize: boolean;
  aiAttentionAnalysisEnabled: boolean;
  aiAutoAnalyzeOnOpen: boolean;
  showAttentionHighlights: boolean;
  showArticleQuality: boolean;
  autoFetchFullContent: boolean;
  /** 是否在阅读器工具栏显示「获取全文」按钮，默认关闭 */
  showFetchFullContentButton: boolean;
  /** 是否在侧栏悬停订阅源时显示最近更新时间，默认开启 */
  showFeedUpdateTime: boolean;
  articleTitleLines: 1 | 2 | 3;
  articleExcerptLines: 1 | 2 | 3;
  /**
   * 弹窗里「未读」列表的取数范围：
   * - 'all'   全部未读
   * - 'time'  最近若干天内发布的未读
   * - 'count' 最近若干篇文章里的未读
   */
  popupUnreadMode: 'all' | 'time' | 'count';
  /** count 模式下扫描的最近文章篇数 */
  popupRecentCount: number;
  /** time 模式下回溯的天数 */
  popupRecentDays: number;
}

// RSS Feed types
export interface RSSFeed {
  title: string;
  description?: string;
  link?: string;
  items: RSSItem[];
}

/** RSS/Atom 附件。种子站通常用它挂 .torrent 文件。 */
export interface FeedEnclosure {
  url: string;
  type?: string;
  /** 字节数；未知则为 undefined */
  length?: number;
  title?: string;
}

export interface RSSItem {
  title: string;
  link: string;
  description?: string;
  content?: string;
  author?: string;
  pubDate?: string;
  guid?: string;
  /** 附件列表；没有附件时为 undefined */
  enclosures?: FeedEnclosure[];
  /** 正文中的磁力链接，已去重；无则为空数组 */
  magnets?: string[];
  /** 做种数（nyaa 等站提供） */
  seeders?: number;
  /** 下载中数 */
  leechers?: number;
  /** BitTorrent infoHash（小写十六进制） */
  infoHash?: string;
  /** 站点给出的分类名 */
  category?: string;
  /** 站点给出的人类可读大小，如 "1.8 GiB" */
  size?: string;
}

// UI State types
export type ViewMode = 'list' | 'compact' | 'card';
export type SortBy = 'date-desc' | 'date-asc' | 'title' | 'feed';
export type FilterBy = 'all' | 'unread' | 'starred' | 'today';

export interface UIState {
  selectedFeedId?: string;
  selectedFolderId?: string;
  selectedArticleId?: string;
  viewMode: ViewMode;
  sortBy: SortBy;
  filterBy: FilterBy;
  searchQuery: string;
  sidebarWidth: number;
  articleListWidth: number;
  specialView?: 'digest';
}
