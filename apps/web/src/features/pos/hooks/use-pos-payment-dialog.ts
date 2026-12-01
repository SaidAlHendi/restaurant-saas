import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  convertMinorToDisplay,
  currencyDigits,
  currencySymbol,
  displayFractionDigits,
  formatDisplayMinor,
  formatMoney,
  isDisplayConversionActive,
  type OrderDetail,
  type PaymentMethod,
} from '@app/shared';

import { randomUuid } from '../../../lib/uuid.js';
import { useCapturePaymentMutation, useChangeOrderStatusMutation } from '../../orders/orders.api.js';
import { parseOrdersApiErrorCode } from '../../orders/orders-api-errors.js';
import { showOrdersApiError } from '../../orders/show-orders-api-error.js';
import {
  applyNumpadKey,
  cashChangeMinor,
  minorToNumpadText,
  type NumpadKey,
  numpadTextToMinor,
  quickTenderAmounts,
} from '../pos-payment.utils.js';

export function usePosPaymentDialog(input: {
  branchId: string | null;
  order: OrderDetail | undefined;
  acceptsCard: boolean;
  /** `print` is true when the cashier chose Pay + print. */
  onPaymentCaptured: (opts?: { print: boolean }) => void;
  /** Whether the host can print a receipt after paying; hides the Pay + print button when false. */
  canPrint?: boolean;
  onDismissUnpaid?: () => void;
  onDiscarded?: () => void;
  uiLocale: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dialogOrder, setDialogOrder] = useState<OrderDetail | undefined>(undefined);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [tenderedText, setTenderedText] = useState('');
  // The first key after opening (or after a chip) replaces the pre-filled amount instead of appending to it.
  const [tenderedFresh, setTenderedFresh] = useState(true);
  const [clientPaymentId, setClientPaymentId] = useState<string | null>(null);
  const [capturePayment, captureState] = useCapturePaymentMutation();
  const [changeStatus, discardState] = useChangeOrderStatusMutation();

  const activeOrder = dialogOrder ?? input.order;
  // Only a brand-new, unpaid draft can be thrown away here (needs no manager approval).
  const canDiscard = activeOrder?.status === 'draft' && activeOrder.payments.length === 0;
  const dueMinor = activeOrder?.dueMinor ?? 0;

  // With a display currency the cashier counts that currency: the dialog works in it throughout.
  const cash = useMemo(() => cashCurrencyFor(activeOrder, input.uiLocale), [activeOrder, input.uiLocale]);
  const cashDueMinor = cash.toCash(dueMinor);
  const tenderedMinor = numpadTextToMinor(tenderedText, cash.scale);

  const setTenderedMinor = useCallback(
    (amount: number | null) => {
      setTenderedText(amount === null ? '' : minorToNumpadText(amount, cash.scale));
      setTenderedFresh(true);
    },
    [cash.scale],
  );

  const pressKey = useCallback(
    (key: NumpadKey) => {
      setTenderedText((current) => {
        const base = tenderedFresh && key !== 'back' && key !== 'clear' ? '' : current;
        return applyNumpadKey(base, key, cash.decimals);
      });
      setTenderedFresh(false);
    },
    [cash.decimals, tenderedFresh],
  );

  const openForOrder = useCallback(
    (order?: OrderDetail) => {
      const target = order ?? input.order;
      if (!target) {
        return;
      }
      setDialogOrder(target);
      setMethod('cash');
      const targetCash = cashCurrencyFor(target, input.uiLocale);
      setTenderedText(
        target.dueMinor > 0 ? minorToNumpadText(targetCash.toCash(target.dueMinor), targetCash.scale) : '',
      );
      setTenderedFresh(true);
      setClientPaymentId(randomUuid());
      setOpen(true);
    },
    [input.order, input.uiLocale],
  );

  const dismiss = useCallback(() => {
    const order = dialogOrder ?? input.order;
    if (order !== undefined && order.dueMinor > 0) {
      input.onDismissUnpaid?.();
    }
    setOpen(false);
    setDialogOrder(undefined);
    setClientPaymentId(null);
  }, [dialogOrder, input]);

  const discard = useCallback(async () => {
    if (!input.branchId || !activeOrder || !canDiscard) {
      return;
    }
    const result = await changeStatus({
      branchId: input.branchId,
      orderId: activeOrder.id,
      body: {
        to: 'cancelled',
        expectedVersion: activeOrder.version,
        reason: t('pos.payment.discardReason'),
      },
    });
    if ('error' in result) {
      showOrdersApiError(result.error, t);
      return;
    }
    setOpen(false);
    setDialogOrder(undefined);
    setClientPaymentId(null);
    input.onDiscarded?.();
  }, [activeOrder, canDiscard, changeStatus, input, t]);

  // Nothing left to pay (paid elsewhere, version conflict after a captured payment, stale
  // refetch): never leave an unpayable dialog stuck on screen.
  const nothingDue = open && activeOrder !== undefined && activeOrder.dueMinor <= 0;
  useEffect(() => {
    if (nothingDue) {
      setOpen(false);
      setDialogOrder(undefined);
      setClientPaymentId(null);
    }
  }, [nothingDue]);

  const quickAmounts = useMemo(() => quickTenderAmounts(cashDueMinor), [cashDueMinor]);

  const changeMinor = useMemo(() => {
    if (method !== 'cash' || tenderedMinor === null) {
      return null;
    }
    return cashChangeMinor(tenderedMinor, cashDueMinor);
  }, [cashDueMinor, method, tenderedMinor]);

  const canSubmit =
    input.branchId !== null &&
    activeOrder !== undefined &&
    dueMinor > 0 &&
    !captureState.isLoading &&
    (method === 'card' || (tenderedMinor !== null && tenderedMinor >= cashDueMinor));

  const submit = useCallback(async (opts?: { print: boolean }) => {
    if (!input.branchId || !activeOrder || !canSubmit || clientPaymentId === null) {
      return;
    }
    const body =
      method === 'cash'
        ? {
            clientPaymentId,
            expectedVersion: activeOrder.version,
            method: 'cash' as const,
            amountMinor: dueMinor,
            ...(cash.converted
              ? { displayTenderedMinor: tenderedMinor ?? cashDueMinor }
              : { tenderedMinor: tenderedMinor ?? dueMinor }),
          }
        : {
            clientPaymentId,
            expectedVersion: activeOrder.version,
            method: 'card' as const,
            amountMinor: dueMinor,
          };

    const result = await capturePayment({
      branchId: input.branchId,
      orderId: activeOrder.id,
      body,
      idempotencyKey: clientPaymentId,
    });

    if ('error' in result) {
      if (parseOrdersApiErrorCode(result.error) === 'ORDER_VERSION_CONFLICT') {
        input.onPaymentCaptured();
      }
      showOrdersApiError(result.error, t);
      return;
    }

    setOpen(false);
    setDialogOrder(undefined);
    setClientPaymentId(null);
    input.onPaymentCaptured(opts);
  }, [
    activeOrder,
    canSubmit,
    capturePayment,
    cash.converted,
    cashDueMinor,
    dueMinor,
    input,
    method,
    t,
    tenderedMinor,
    clientPaymentId,
  ]);

  const showCard = input.acceptsCard;

  return {
    open,
    openForOrder,
    close: dismiss,
    showCard,
    method,
    setMethod,
    tenderedMinor,
    setTenderedMinor,
    tenderedText,
    pressKey,
    currencySymbol: cash.symbol,
    canPrint: input.canPrint ?? false,
    quickAmounts,
    changeMinor,
    dueLabel: cash.format(cashDueMinor),
    changeLabel: changeMinor === null ? null : cash.format(changeMinor),
    canSubmit,
    submitting: captureState.isLoading,
    submit,
    canDiscard,
    discarding: discardState.isLoading,
    discard,
    /** Currency the cash fields are in (the display currency when the order has one). */
    currency: cash.currency,
    uiLocale: input.uiLocale,
    formatMinorLabel: cash.format,
    labels: {
      title: t('pos.payment.title'),
      due: t('pos.payment.due'),
      methodCash: t('pos.payment.methodCash'),
      methodCard: t('pos.payment.methodCard'),
      tendered: t('pos.payment.tendered'),
      change: t('pos.payment.change'),
      confirm: t('pos.payment.confirm'),
      confirmPrint: t('pos.payment.confirmPrint'),
      backspace: t('pos.payment.backspace'),
      clear: t('pos.payment.clear'),
      cancel: t('pos.actions.cancel'),
      discard: t('pos.payment.discard'),
    },
  };
}

type CashCurrency = {
  currency: string;
  symbol: string;
  converted: boolean;
  /** Minor-unit digits of the cash currency (1 whole unit = 10^scale minor units). */
  scale: number;
  /** How many decimals the cashier may type (0 when the rounding step is whole units). */
  decimals: number;
  /** Order-currency minor units -> minor units of the currency the cashier counts. */
  toCash: (orderMinor: number) => number;
  format: (cashMinor: number) => string;
};

function cashCurrencyFor(order: OrderDetail | undefined, uiLocale: string): CashCurrency {
  const currency = order?.currency ?? 'USD';
  const display = order?.display;
  if (!isDisplayConversionActive(currency, display)) {
    return {
      currency,
      symbol: currencySymbol(currency, uiLocale),
      converted: false,
      scale: currencyDigits(currency),
      decimals: currencyDigits(currency),
      toCash: (orderMinor) => orderMinor,
      format: (cashMinor) => formatMoney(cashMinor, currency, uiLocale),
    };
  }
  return {
    currency: display.currency,
    symbol: currencySymbol(display.currency, uiLocale),
    converted: true,
    scale: currencyDigits(display.currency),
    decimals: displayFractionDigits(display, 'total'),
    toCash: (orderMinor) => convertMinorToDisplay(orderMinor, currency, display, 'total'),
    format: (cashMinor) => formatDisplayMinor(cashMinor, display, uiLocale, 'total'),
  };
}
