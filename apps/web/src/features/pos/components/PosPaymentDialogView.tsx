import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@app/ui';

import { DeleteIcon, PrinterIcon } from 'lucide-react';

import type { NumpadKey } from '../pos-payment.utils.js';
import type { usePosPaymentDialog } from '../hooks/use-pos-payment-dialog.js';

const NUMPAD_KEYS: readonly NumpadKey[] = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'back'];

type PaymentVm = ReturnType<typeof usePosPaymentDialog>;

export type PosPaymentDialogViewProps = PaymentVm;

export function PosPaymentDialogView(props: PosPaymentDialogViewProps) {
  const {
    open,
    close,
    method,
    setMethod,
    tenderedText,
    setTenderedMinor,
    pressKey,
    currencySymbol,
    canPrint,
    quickAmounts,
    changeLabel,
    dueLabel,
    canSubmit,
    submitting,
    submit,
    labels,
    showCard,
  } = props;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p className="text-muted-foreground text-sm">
            {labels.due}:{' '}
            <span className="text-foreground font-semibold tabular-nums">{dueLabel}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="touch"
              variant={method === 'cash' ? 'default' : 'outline'}
              onClick={() => {
                setMethod('cash');
              }}
            >
              {labels.methodCash}
            </Button>
            {showCard ? (
              <Button
                type="button"
                size="touch"
                variant={method === 'card' ? 'default' : 'outline'}
                onClick={() => {
                  setMethod('card');
                }}
              >
                {labels.methodCard}
              </Button>
            ) : null}
          </div>
          {method === 'cash' ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label id="pos-tendered-label">{labels.tendered}</Label>
                {/* Display only: the cashier enters the amount on the keypad below, so no on-screen keyboard opens. */}
                <div
                  role="status"
                  aria-labelledby="pos-tendered-label"
                  dir="ltr"
                  className="bg-background flex h-16 items-center rounded-md border px-4 text-3xl font-semibold tabular-nums"
                >
                  <span className="text-muted-foreground me-2 text-xl font-normal">{currencySymbol}</span>
                  <span className={tenderedText === '' ? 'text-muted-foreground' : ''}>
                    {tenderedText === '' ? '0' : tenderedText}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ms-auto"
                    onClick={() => {
                      pressKey('clear');
                    }}
                  >
                    {labels.clear}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {quickAmounts.map((amount) => (
                  <Button
                    key={String(amount)}
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => {
                      setTenderedMinor(amount);
                    }}
                  >
                    {props.formatMinorLabel(amount)}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2" dir="ltr">
                {NUMPAD_KEYS.map((key) => (
                  <Button
                    key={key}
                    type="button"
                    variant={key === 'back' ? 'outline' : 'secondary'}
                    className="h-14 text-xl"
                    aria-label={key === 'back' ? labels.backspace : undefined}
                    onClick={() => {
                      pressKey(key);
                    }}
                  >
                    {key === 'back' ? <DeleteIcon aria-hidden /> : key}
                  </Button>
                ))}
              </div>
              {changeLabel ? (
                <p className="text-base">
                  {labels.change}: <span className="text-lg font-semibold tabular-nums">{changeLabel}</span>
                </p>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter className="sm:flex-wrap">
          {props.canDiscard ? (
            // Own row under the Cancel / Record pair: a rare, destructive action stays quiet but reachable.
            <Button
              type="button"
              variant="ghost"
              size="touch"
              className="text-destructive hover:text-destructive sm:order-last sm:basis-full"
              isLoading={props.discarding}
              onClick={() => {
                void props.discard();
              }}
            >
              {labels.discard}
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="touch" onClick={close}>
            {labels.cancel}
          </Button>
          <Button
            type="button"
            size="touch"
            disabled={!canSubmit}
            isLoading={submitting}
            onClick={() => {
              void submit({ print: false });
            }}
          >
            {labels.confirm}
          </Button>
          {canPrint ? (
            <Button
              type="button"
              size="touch"
              disabled={!canSubmit}
              isLoading={submitting}
              onClick={() => {
                void submit({ print: true });
              }}
            >
              <PrinterIcon aria-hidden />
              {labels.confirmPrint}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
