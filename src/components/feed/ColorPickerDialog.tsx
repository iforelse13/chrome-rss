import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ITEM_BACKGROUND_COLORS } from '@/lib/utils/color';

interface ColorPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  value?: string;
  onSelect: (color?: string) => void;
}

export const ColorPickerDialog: React.FC<ColorPickerDialogProps> = ({
  open,
  onOpenChange,
  title,
  value,
  onSelect,
}) => {
  const { t } = useTranslation();

  const choose = (color?: string) => {
    onSelect(color);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-6 shadow-xl dark:bg-gray-900">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mb-4 text-sm text-gray-500 dark:text-gray-400">
            {t('sidebar.colorHint')}
          </Dialog.Description>

          <div className="grid grid-cols-3 gap-3">
            {ITEM_BACKGROUND_COLORS.map(color => (
              <button
                key={color}
                type="button"
                onClick={() => choose(color)}
                className="flex h-12 items-center justify-center rounded-md border border-gray-300 transition-transform hover:scale-105 dark:border-gray-600"
                style={{ backgroundColor: color }}
                aria-label={color}
              >
                {value?.toLowerCase() === color.toLowerCase() && (
                  <Check className="h-5 w-5 text-gray-700" />
                )}
              </button>
            ))}
          </div>

          <div className="mt-5 flex items-center justify-between">
            <Button variant="outline" onClick={() => choose(undefined)}>
              {t('sidebar.colorReset')}
            </Button>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
