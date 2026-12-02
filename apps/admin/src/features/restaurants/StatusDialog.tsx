import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from '@app/ui';

import type { RestaurantDetailVm } from './use-restaurant-detail-page.js';

/** Suspend / reactivate confirmation with the required reason that goes to the audit log. */
export function StatusDialog({ vm, name }: { vm: RestaurantDetailVm; name: string }) {
  const { t } = vm;
  const key = vm.isSuspended ? 'reactivate' : 'suspend';
  const showError = vm.reason !== '' && !vm.reasonValid;
  return (
    <Dialog
      open={vm.confirmOpen}
      onOpenChange={(open) => {
        if (!vm.isChangingStatus) vm.setConfirmOpen(open);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`restaurants.${key}Title`, { name })}</DialogTitle>
          <DialogDescription>{t(`restaurants.${key}Body`)}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-1.5">
          <Label htmlFor="status-reason">{t('restaurants.reasonLabel')}</Label>
          <Textarea
            id="status-reason"
            rows={3}
            maxLength={vm.reasonMax}
            value={vm.reason}
            aria-invalid={showError}
            aria-describedby="status-reason-hint"
            onChange={(event) => {
              vm.setReason(event.target.value);
            }}
          />
          <p
            id="status-reason-hint"
            className={showError ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}
          >
            {t('restaurants.reasonHint', { min: vm.reasonMin, max: vm.reasonMax })}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={vm.isChangingStatus}
            onClick={() => {
              vm.setConfirmOpen(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant={vm.isSuspended ? 'default' : 'destructive'}
            isLoading={vm.isChangingStatus}
            disabled={!vm.reasonValid || vm.isChangingStatus}
            onClick={vm.confirmStatusChange}
          >
            {t(`restaurants.${key}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
