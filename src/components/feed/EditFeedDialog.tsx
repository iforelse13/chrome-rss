import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Switch from '@radix-ui/react-switch';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import type { Feed } from '@/types';
import { updateFeed } from '@/lib/storage/db';
import { normalizeUpdateInterval } from '@/lib/fetcher/feed-scheduler';
import { useAppStore } from '@/store';
import { buildFolderTree, folderPath } from '@/lib/utils/folder-tree';

interface EditFeedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feed: Feed | null;
  onSaved: () => void;
}

export const EditFeedDialog: React.FC<EditFeedDialogProps> = ({
  open,
  onOpenChange,
  feed,
  onSaved,
}) => {
  const { t } = useTranslation();
  const settings = useAppStore(state => state.settings);
  const folders = useAppStore(state => state.folders);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [parentId, setParentId] = useState('');
  const [fullContentFetch, setFullContentFetch] = useState(false);
  const [updateInterval, setUpdateInterval] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const globalInterval = normalizeUpdateInterval(settings?.defaultUpdateInterval);

  useEffect(() => {
    if (feed) {
      setName(feed.title);
      setUrl(feed.url);
      setParentId(feed.folderId ?? '');
      setFullContentFetch(!!feed.fullContentFetch);
      // 无效间隔（0、负数）在库里的含义是「用全局默认」，输入框留空表示同样的意思
      setUpdateInterval(feed.updateInterval > 0 ? String(feed.updateInterval) : '');
      setError('');
    }
  }, [feed, open]);

  const parentOptions = React.useMemo(() => {
    const options: { id: string; label: string }[] = [];
    const walk = (nodes: ReturnType<typeof buildFolderTree>) => {
      for (const node of nodes) {
        options.push({ id: node.folder.id, label: folderPath(folders, node.folder.id) });
        walk(node.children);
      }
    };
    walk(buildFolderTree(folders));
    return options;
  }, [folders]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feed) return;

    const trimmedName = name.trim();
    const trimmedUrl = url.trim();

    if (!trimmedName || !trimmedUrl) {
      setError(t('editFeed.nameUrlRequired'));
      return;
    }

    try {
      new URL(trimmedUrl);
    } catch {
      setError(t('editFeed.urlInvalid'));
      return;
    }

    // 留空 = 使用全局默认（存 0）；填写了非正数视为非法输入
    const trimmedInterval = updateInterval.trim();
    let nextUpdateInterval = 0;
    if (trimmedInterval !== '') {
      const parsed = Number(trimmedInterval);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError(t('editFeed.updateIntervalInvalid'));
        return;
      }
      nextUpdateInterval = Math.round(parsed);
    }

    setLoading(true);
    setError('');
    try {
      // 换了 URL 就等于换了一个源，旧的 etag/Last-Modified 属于上一个地址，
      // 继续带着发 If-None-Match 可能收到不匹配的 304，所以一并清掉
      const urlChanged = trimmedUrl !== feed.url;
      await updateFeed(feed.id, {
        title: trimmedName,
        url: trimmedUrl,
        folderId: parentId || undefined,
        fullContentFetch,
        updateInterval: nextUpdateInterval,
        ...(urlChanged ? { etag: undefined, lastModified: undefined } : {}),
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      console.error('Failed to update feed:', err);
      setError(t('editFeed.saveFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 z-50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white dark:bg-gray-900 rounded-lg shadow-xl p-6 w-full max-w-md z-50">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t('editFeed.title')}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="sr-only">
            {t('editFeed.description')}
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="feed-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('editFeed.nameLabel')}
              </label>
              <Input
                id="feed-name"
                type="text"
                placeholder={t('editFeed.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label
                htmlFor="feed-url-edit"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('editFeed.urlLabel')}
              </label>
              <Input
                id="feed-url-edit"
                type="url"
                placeholder="https://example.com/feed.xml"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-gray-200 dark:border-gray-700 p-3">
              <Switch.Root
                id="full-content-fetch"
                checked={fullContentFetch}
                onCheckedChange={setFullContentFetch}
                className="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 data-[state=checked]:bg-primary-600 data-[state=unchecked]:bg-gray-200 dark:data-[state=unchecked]:bg-gray-600 mt-0.5"
              >
                <Switch.Thumb className="pointer-events-none block h-4 w-4 rounded-full bg-white shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
              </Switch.Root>
              <div className="flex-1">
                <label
                  htmlFor="full-content-fetch"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer"
                >
                  {t('editFeed.fullContentFetchLabel')}
                </label>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {t('editFeed.fullContentFetchDesc')}
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="feed-update-interval"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('editFeed.updateIntervalLabel')}
              </label>
              <Input
                id="feed-update-interval"
                type="number"
                min="1"
                placeholder={t('editFeed.updateIntervalPlaceholder', { minutes: globalInterval })}
                value={updateInterval}
                onChange={(e) => setUpdateInterval(e.target.value)}
              />
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {t('editFeed.updateIntervalDesc', { minutes: globalInterval })}
              </p>
            </div>

            <div>
              <label
                htmlFor="feed-folder-edit"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('editFeed.folderLabel')}
              </label>
              <select
                id="feed-folder-edit"
                value={parentId}
                onChange={e => setParentId(e.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              >
                <option value="">{t('editFeed.folderNone')}</option>
                {parentOptions.map(option => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {error && (
              <div className="text-sm text-red-600 dark:text-red-400">{error}</div>
            )}

            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={loading}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? t('editFeed.saving') : t('editFeed.save')}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
