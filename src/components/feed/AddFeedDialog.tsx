import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Switch from '@radix-ui/react-switch';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { feedFetcher } from '@/lib/fetcher/feed-fetcher';
import { normalizeUpdateInterval } from '@/lib/fetcher/feed-scheduler';
import { updateUnreadBadge } from '@/lib/chrome/badge';
import { useAppStore } from '@/store';
import { buildFolderTree, folderPath } from '@/lib/utils/folder-tree';
import { cn } from '@/lib/utils';

interface AddFeedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFeedAdded: () => void;
}

export const AddFeedDialog: React.FC<AddFeedDialogProps> = ({
  open,
  onOpenChange,
  onFeedAdded,
}) => {
  const { t } = useTranslation();
  const { folders, settings } = useAppStore();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [fullContentFetch, setFullContentFetch] = useState(false);
  const [updateInterval, setUpdateInterval] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState('');

  const globalInterval = normalizeUpdateInterval(settings?.defaultUpdateInterval);

  const folderOptions = useMemo(() => {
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

  const handleCheck = async () => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setCheckMessage({ ok: false, text: t('addFeed.urlRequired') });
      return;
    }
    try {
      new URL(trimmedUrl);
    } catch {
      setCheckMessage({ ok: false, text: t('addFeed.urlInvalid') });
      return;
    }

    setChecking(true);
    setCheckMessage(null);
    try {
      const result = await feedFetcher.fetchFeed(trimmedUrl);
      if (result.notModified || !result.feed) {
        setCheckMessage({ ok: false, text: t('addFeed.checkFailed') });
      } else {
        setCheckMessage({
          ok: true,
          text: t('addFeed.checkOk', { title: result.feed.title || trimmedUrl }),
        });
      }
    } catch (err) {
      setCheckMessage({
        ok: false,
        text: err instanceof Error ? err.message : t('addFeed.checkFailed'),
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedUrl = url.trim();
    try {
      new URL(trimmedUrl);
    } catch {
      setError(t('addFeed.urlInvalid'));
      return;
    }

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
    try {
      await feedFetcher.subscribe(trimmedUrl, folderId || undefined, {
        title: name.trim() || undefined,
        fullContentFetch,
        updateInterval: nextUpdateInterval,
      });

      setName('');
      setUrl('');
      setFolderId('');
      setFullContentFetch(false);
      setUpdateInterval('');
      setCheckMessage(null);
      onOpenChange(false);
      onFeedAdded();
      await updateUnreadBadge();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add feed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 z-50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white dark:bg-gray-900 rounded-lg shadow-xl p-6 w-full max-w-md z-50 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t('addFeed.title')}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="sr-only">
            {t('addFeed.description')}
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="new-feed-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('addFeed.nameLabel')}
              </label>
              <Input
                id="new-feed-name"
                type="text"
                placeholder={t('addFeed.namePlaceholder')}
                value={name}
                onChange={e => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label
                htmlFor="new-feed-url"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('addFeed.urlLabel')}
              </label>
              <div className="flex gap-2">
                <Input
                  id="new-feed-url"
                  type="url"
                  placeholder="https://example.com/feed.xml"
                  value={url}
                  onChange={e => {
                    setUrl(e.target.value);
                    setCheckMessage(null);
                  }}
                  required
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleCheck()}
                  disabled={checking || !url.trim()}
                >
                  {checking ? t('addFeed.checking') : t('addFeed.check')}
                </Button>
              </div>
              {checkMessage && (
                <p className={cn(
                  'mt-1 text-xs',
                  checkMessage.ok
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                )}>
                  {checkMessage.text}
                </p>
              )}
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-gray-200 dark:border-gray-700 p-3">
              <Switch.Root
                id="new-feed-full-content"
                checked={fullContentFetch}
                onCheckedChange={setFullContentFetch}
                className="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 data-[state=checked]:bg-primary-600 data-[state=unchecked]:bg-gray-200 dark:data-[state=unchecked]:bg-gray-600 mt-0.5"
              >
                <Switch.Thumb className="pointer-events-none block h-4 w-4 rounded-full bg-white shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
              </Switch.Root>
              <div className="flex-1">
                <label
                  htmlFor="new-feed-full-content"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer"
                >
                  {t('addFeed.fullContentFetchLabel')}
                </label>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {t('addFeed.fullContentFetchDesc')}
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-feed-update-interval"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('addFeed.updateIntervalLabel')}
              </label>
              <Input
                id="new-feed-update-interval"
                type="number"
                min="1"
                placeholder={t('addFeed.updateIntervalPlaceholder', { minutes: globalInterval })}
                value={updateInterval}
                onChange={e => setUpdateInterval(e.target.value)}
              />
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {t('addFeed.updateIntervalDesc', { minutes: globalInterval })}
              </p>
            </div>

            <div>
              <label
                htmlFor="new-feed-folder"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                {t('addFeed.folderLabel')}
              </label>
              <select
                id="new-feed-folder"
                value={folderId}
                onChange={e => setFolderId(e.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              >
                <option value="">{t('addFeed.folderNone')}</option>
                {folderOptions.map(option => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {error && <div className="text-sm text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={loading}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? t('addFeed.adding') : t('addFeed.submit')}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
