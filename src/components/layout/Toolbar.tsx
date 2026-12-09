import React, { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Settings, Search, Upload, HardDrive, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ImportExportDialog } from '@/components/feed/ImportExportDialog';
import { StorageManagementDialog } from '@/components/feed/StorageManagementDialog';
import { useAppStore } from '@/store';
import { showProgressToast, showToast } from '@/lib/chrome/download-toast';
import { cn } from '@/lib/utils';

type RefreshState = 'idle' | 'refreshing' | 'success' | 'error';

export const Toolbar: React.FC = () => {
  const { t } = useTranslation();
  const { uiState, setUIState, feeds, loadFeeds, loadFolders } = useAppStore();
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showStorageDialog, setShowStorageDialog] = useState(false);
  const [refreshState, setRefreshState] = useState<RefreshState>('idle');
  const resetTimerRef = useRef<number | null>(null);
  const refreshing = refreshState === 'refreshing';

  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    },
    []
  );

  /** 刷新结束后短暂展示绿色对勾 / 红色叉号，再恢复成普通刷新图标 */
  const settleRefresh = (state: 'success' | 'error') => {
    setRefreshState(state);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = null;
      setRefreshState('idle');
    }, 2200);
  };

  const handleRefresh = () => {
    if (refreshing) return;
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setRefreshState('refreshing');
    const dismissProgress = showProgressToast(
      t('toolbar.refreshProgress', { current: 0, total: feeds.length })
    );
    chrome.runtime?.sendMessage({ type: 'UPDATE_ALL_FEEDS', force: true }, (response?: { success?: boolean; error?: string; failedTitles?: string[] }) => {
      dismissProgress();
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError.message);
        showToast(t('toolbar.refreshFailed'));
        settleRefresh('error');
        return;
      }
      if (response && !response.success) {
        console.error(response.error);
        showToast(t('toolbar.refreshFailed'));
        settleRefresh('error');
        return;
      }
      if (response?.failedTitles?.length) {
        showToast(`${t('toolbar.refreshFailed')}：${response.failedTitles.join('、')}`);
        settleRefresh('error');
      } else {
        showToast(t('toolbar.refreshCompleted'));
        settleRefresh('success');
      }
      loadFeeds();
    });
  };

  const handleImportCompleted = () => {
    loadFeeds();
    loadFolders();
  };

  return (
    <>
      <div className="h-14 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex items-center px-4 gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefresh}
            title={t('toolbar.refresh')}
            disabled={refreshing}
            className={cn(
              'transition-colors duration-300',
              refreshState === 'success' &&
                'bg-green-50 text-green-600 hover:bg-green-50 dark:bg-green-900/20 dark:text-green-400 dark:hover:bg-green-900/20',
              refreshState === 'error' &&
                'bg-red-50 text-red-600 hover:bg-red-50 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/20'
            )}
          >
            {refreshing ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : refreshState === 'success' ? (
              <Check className="feed-check-success h-4 w-4" />
            ) : refreshState === 'error' ? (
              <X className="h-4 w-4" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
          </Button>
        </div>

        <div className="flex-1 max-w-md">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder={t('toolbar.searchPlaceholder')}
              value={uiState.searchQuery}
              onChange={(e) => setUIState({ searchQuery: e.target.value })}
              className="pl-10"
            />
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowStorageDialog(true)}
            title={t('toolbar.storageManagement')}
          >
            <HardDrive className="w-4 h-4" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowImportDialog(true)}
            title={t('toolbar.importExport')}
          >
            <Upload className="w-4 h-4" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => chrome.runtime.openOptionsPage()}
            title={t('toolbar.settings')}
          >
            <Settings className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <ImportExportDialog
        open={showImportDialog}
        onOpenChange={setShowImportDialog}
        onCompleted={handleImportCompleted}
      />

      <StorageManagementDialog
        open={showStorageDialog}
        onOpenChange={setShowStorageDialog}
        onCompleted={handleImportCompleted}
      />
    </>
  );
};
