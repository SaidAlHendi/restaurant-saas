import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { toast } from '@app/ui';
import type { CatalogRealtimePayload, OrderDetail, OrderStatus } from '@app/shared';

import { baseApi } from '../../../app/api/base-api.js';
import { useAppDispatch, useAppSelector } from '../../../app/hooks.js';
import type { RealtimeEvent } from '../../../lib/realtime.js';
import { localizedName } from '../../../lib/localized-name.js';
import { intlLocaleForUi, moneyFormatter, orderMoneyFormatter } from '../../../lib/money.js';
import { randomUuid } from '../../../lib/uuid.js';
import { useListBillsQuery } from '../../bills/bills.api.js';
import { cartActions, cartHasUnsavedLines } from '../../cart/cart.slice.js';
import type { CartLine, CartLineInput, CartOrderType } from '../../cart/cart.types.js';
import { cartTotalsPreview, mergeCartLine } from '../../cart/cart.utils.js';
import { useBranchRealtime } from '../../realtime/use-branch-realtime.js';
import { applyDashboardBranchChange } from '../../session/apply-dashboard-branch-change.js';
import {
  selectCan,
  selectCurrentBranchId,
  selectSessionBranches,
  selectSessionOrg,
} from '../../session/session.selectors.js';
import { useListDiningTablesQuery } from '../../tables/tables.api.js';
import { ordersApi, useCreateOrderMutation, useListOrdersQuery } from '../../orders/orders.api.js';
import {
  ALL_CATEGORIES,
  lastLineOfProduct,
  quantityByProduct,
  unavailableProductIds,
  visiblePosProducts,
} from '../pos-catalog.utils.js';
import { orderStatusBadgeTone } from '../../orders/orders-display.utils.js';
import { posLocalizedName } from '../pos-label.utils.js';
import { buildCreateOrderBody, cartForBranchOrderTypes } from '../pos-order.utils.js';
import { posOrderTagsForEvent } from '../pos-realtime.utils.js';
import { useGetPosMenuQuery } from '../pos.api.js';
import type { PosMenuProduct } from './use-pos-modifier-sheet.js';
import { usePosModifierSheet } from './use-pos-modifier-sheet.js';
import { isExchangeRateStale } from '../../settings/currency-settings-form.utils.js';
import { orderIsPaid } from '../pos-order-detail.utils.js';
import { usePosOrderDetail } from './use-pos-order-detail.js';
import { readPrintAdditions, writePrintAdditions } from '../pos-print-pref.js';
import { shouldShowSentToKitchenToast } from '../pos-payment-toast.utils.js';
import { usePosPaymentDialog } from './use-pos-payment-dialog.js';
import { usePosLockRequest } from '../pos-lock-context.js';

const MENU_REFETCH_DEBOUNCE_MS = 500;

export function usePosPage() {
  const { t, i18n } = useTranslation();
  const requestLock = usePosLockRequest();
  const dispatch = useAppDispatch();
  const org = useAppSelector(selectSessionOrg);
  const branches = useAppSelector(selectSessionBranches);
  const branchId = useAppSelector(selectCurrentBranchId);
  const cart = useAppSelector((state) => state.cart);
  const hasCartLines = useAppSelector(cartHasUnsavedLines);
  const canCancelOrders = useAppSelector(selectCan('orders.cancel'));
  const canReopenOrders = useAppSelector(selectCan('orders.reopen'));
  const canCreateOrders = useAppSelector(selectCan('orders.create'));

  const [activeCategoryId, setActiveCategoryId] = useState<string>(ALL_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [sendError, setSendError] = useState(false);
  const [checkoutOrder, setCheckoutOrder] = useState<OrderDetail | null>(null);
  const [pendingBranchId, setPendingBranchId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  // Add mode is part of the URL (`/pos?addTo=<orderId>`) so the Orders page can send the cashier here.
  const [searchParams, setSearchParams] = useSearchParams();
  const addToOrderId = searchParams.get('addTo');
  const isAddingItems = addToOrderId !== null;
  const [printAdditions, setPrintAdditionsState] = useState(readPrintAdditions);
  const [additionLines, setAdditionLines] = useState<CartLine[]>([]);

  const locale = i18n.language.startsWith('ar') ? 'ar' : 'en';
  const uiLocale = intlLocaleForUi(i18n.language);

  const {
    data: menu,
    isLoading,
    isError,
  } = useGetPosMenuQuery(branchId ?? '', {
    skip: !branchId,
  });
  const { data: tablesData } = useListDiningTablesQuery(branchId ?? '', { skip: !branchId });
  const [createOrder, createState] = useCreateOrderMutation();

  // Socket events are hints: refetch the open orders list / that order when it changed.
  const openOrdersRef = useRef<Array<{ id: string; version: number }>>([]);
  const beforePaymentStatusRef = useRef<OrderStatus | null>(null);
  /** Unpaid ready order the cashier tapped "Picked up"/"Served" on: complete it once it is paid. */
  const handoverAfterPayRef = useRef<string | null>(null);
  const onRealtimeEvent = useCallback(
    ({ payload }: RealtimeEvent) => {
      if (!branchId) {
        return;
      }
      const tags = posOrderTagsForEvent(openOrdersRef.current, payload, branchId);
      if (tags.length > 0) {
        dispatch(baseApi.util.invalidateTags(tags));
      }
    },
    [branchId, dispatch],
  );
  const onRealtimeResync = useCallback(() => {
    dispatch(
      baseApi.util.invalidateTags(
        branchId ? ['Order', { type: 'PosMenu', id: branchId }] : ['Order'],
      ),
    );
  }, [branchId, dispatch]);
  // A burst of catalog edits refetches the menu once.
  const menuRefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCatalogUpdated = useCallback(
    (payload: CatalogRealtimePayload) => {
      if (payload.branchId !== branchId) {
        return;
      }
      if (menuRefetchTimerRef.current !== null) {
        clearTimeout(menuRefetchTimerRef.current);
      }
      menuRefetchTimerRef.current = setTimeout(() => {
        menuRefetchTimerRef.current = null;
        dispatch(baseApi.util.invalidateTags([{ type: 'PosMenu', id: payload.branchId }]));
      }, MENU_REFETCH_DEBOUNCE_MS);
    },
    [branchId, dispatch],
  );
  useEffect(
    () => () => {
      if (menuRefetchTimerRef.current !== null) {
        clearTimeout(menuRefetchTimerRef.current);
      }
    },
    [],
  );
  const realtime = useBranchRealtime({
    branchId,
    onEvent: onRealtimeEvent,
    onResync: onRealtimeResync,
    onCatalogUpdated,
  });

  const { data: openOrdersData, isLoading: openOrdersLoading } = useListOrdersQuery(
    { branchId: branchId ?? '', query: { activeOnly: true, pageSize: 100 } },
    // Polling is only a fallback while the socket is down.
    { skip: !branchId, pollingInterval: realtime.isOnline ? 0 : 60_000 },
  );

  useEffect(() => {
    openOrdersRef.current = openOrdersData?.items ?? [];
  }, [openOrdersData]);

  const defaultLocale = org?.defaultLocale ?? 'en';

  const addAdditionLine = useCallback((line: CartLineInput) => {
    setAdditionLines((prev) => mergeCartLine(prev, { ...line, localId: randomUuid() }));
  }, []);

  const clearAdditionLines = useCallback(() => {
    setAdditionLines([]);
  }, []);

  // Items being added to a sent order that left the menu are dropped (the server would reject them).
  useEffect(() => {
    if (!menu || additionLines.length === 0) {
      return;
    }
    const gone = unavailableProductIds(additionLines, menu.categories);
    if (gone.size === 0) {
      return;
    }
    setAdditionLines((prev) => prev.filter((line) => !gone.has(line.productId)));
    toast.info(t('pos.cart.unavailableRemoved'));
  }, [menu, additionLines, t]);

  const modifierSheet = usePosModifierSheet({
    locale,
    defaultLocale,
    onAddLine: isAddingItems ? addAdditionLine : undefined,
  });

  useEffect(() => {
    if (branchId) {
      dispatch(cartActions.initCartForBranch(branchId));
    }
  }, [branchId, dispatch]);

  // Coming from the tables page: the chosen table is already selected (a busy one gets a new round).
  const presetTableId = searchParams.get('table');
  useEffect(() => {
    if (!branchId || presetTableId === null || tablesData === undefined) {
      return;
    }
    if (tablesData.items.some((table) => table.id === presetTableId && table.isActive)) {
      dispatch(cartActions.setOrderType('dine_in'));
      dispatch(cartActions.setTableId(presetTableId));
      dispatch(cartActions.setSeat(''));
    }
    setSearchParams({}, { replace: true });
  }, [branchId, dispatch, presetTableId, setSearchParams, tablesData]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // A category from another branch's menu falls back to "All".
  const selectedCategoryId =
    menu?.categories.some((c) => c.id === activeCategoryId) === true
      ? activeCategoryId
      : ALL_CATEGORIES;

  const visibleProducts = useMemo(
    () => (menu ? visiblePosProducts(menu.categories, selectedCategoryId, searchQuery) : []),
    [menu, selectedCategoryId, searchQuery],
  );

  const imageByProductId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const category of menu?.categories ?? []) {
      for (const product of category.products) {
        map.set(product.id, product.imageUrl400);
      }
    }
    return map;
  }, [menu]);

  const productById = useMemo(() => {
    const map = new Map<string, PosMenuProduct>();
    for (const category of menu?.categories ?? []) {
      for (const product of category.products) {
        map.set(product.id, product);
      }
    }
    return map;
  }, [menu]);

  const currency = menu?.branch.currency ?? org?.defaultCurrency ?? 'USD';
  const supportsDineIn = menu?.branch.supportsDineIn ?? true;
  const supportsTakeaway = menu?.branch.supportsTakeaway ?? true;
  // `menu` can still be the previous branch's while the new one loads, so trust its flags only
  // once it belongs to the current branch.
  const menuMatchesBranch = menu !== undefined && menu.branch.id === branchId;
  // A saved cart may hold an order type this branch does not offer. Derive the fixed cart during
  // render so the first view and the first submit are already right; the effect then saves it.
  const effectiveCart = useMemo(
    () =>
      menuMatchesBranch ? cartForBranchOrderTypes(cart, { supportsDineIn, supportsTakeaway }) : cart,
    [cart, menuMatchesBranch, supportsDineIn, supportsTakeaway],
  );
  useEffect(() => {
    if (effectiveCart === cart) {
      return;
    }
    dispatch(cartActions.setOrderType(effectiveCart.orderType));
    dispatch(cartActions.setTableId(effectiveCart.tableId));
    dispatch(cartActions.setBillChoice(effectiveCart.billChoice));
    dispatch(cartActions.setSeat(effectiveCart.seat));
  }, [cart, effectiveCart, dispatch]);

  const totals = useMemo(() => {
    if (!menu) {
      return null;
    }
    return cartTotalsPreview({
      lines: cart.lines,
      taxRateBp: menu.branch.taxRateBp,
      taxInclusive: menu.branch.taxInclusive,
    });
  }, [cart.lines, menu]);

  const formatMinor = useMemo(
    () => moneyFormatter(currency, uiLocale, menu?.display),
    [currency, menu?.display, uiLocale],
  );

  const onProductPress = useCallback(
    (product: PosMenuProduct) => {
      const line: CartLineInput = {
        productId: product.id,
        nameSnapshot: product.name,
        unitPriceMinor: product.priceMinor,
        modifierIds: [],
        modifierNames: {},
        quantity: 1,
        note: '',
      };
      if (isAddingItems) {
        if (product.modifierGroups.length === 0) {
          addAdditionLine(line);
        } else {
          modifierSheet.openForProduct(product);
        }
        return;
      }
      if (product.modifierGroups.length === 0) {
        dispatch(cartActions.addLine(line));
        return;
      }
      modifierSheet.openForProduct(product);
    },
    [addAdditionLine, dispatch, isAddingItems, modifierSheet],
  );

  const onBranchChangeRequest = useCallback(
    (nextBranchId: string) => {
      if (nextBranchId === branchId) {
        return;
      }
      if (hasCartLines) {
        setPendingBranchId(nextBranchId);
        return;
      }
      if (org) {
        applyDashboardBranchChange(dispatch, org.id, nextBranchId);
        dispatch(cartActions.replaceCartBranch(nextBranchId));
      }
    },
    [branchId, dispatch, hasCartLines, org],
  );

  const confirmBranchSwitch = useCallback(() => {
    if (!org || !pendingBranchId) {
      return;
    }
    applyDashboardBranchChange(dispatch, org.id, pendingBranchId);
    dispatch(cartActions.replaceCartBranch(pendingBranchId));
    setPendingBranchId(null);
  }, [dispatch, org, pendingBranchId]);

  const cancelBranchSwitch = useCallback(() => {
    setPendingBranchId(null);
  }, []);

  const branchName = branches.find((b) => b.id === branchId)?.name ?? t('pos.branchUnknown');

  const tableOptions = useMemo(() => {
    const items = tablesData?.items ?? [];
    return items.filter((table) => table.isActive);
  }, [tablesData?.items]);

  const busyTableIds = useMemo(() => {
    const ids = new Set<string>();
    for (const order of openOrdersData?.items ?? []) {
      if (order.tableId !== null) {
        ids.add(order.tableId);
      }
    }
    return ids;
  }, [openOrdersData?.items]);

  const tableLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const table of tableOptions) {
      map.set(table.id, table.label);
    }
    return map;
  }, [tableOptions]);

  const exitAddMode = useCallback(() => {
    setAdditionLines([]);
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const orderDetail = usePosOrderDetail({
    branchId,
    // In add mode the target order is fixed by the URL; picking another open order must not retarget it.
    orderId: addToOrderId ?? selectedOrderId,
    onClose: () => {
      setSelectedOrderId(null);
    },
    menu,
    tableLabelById,
    locale,
    defaultLocale,
    uiLocale,
    additionLines,
    clearAdditionLines,
    isAddingItems,
    onStartAddItems: (orderId: string) => {
      setSelectedOrderId(null);
      setAdditionLines([]);
      setSearchParams({ addTo: orderId });
    },
    onExitAddItems: exitAddMode,
    printAdditions,
    payBeforeSend: menu?.branch.payBeforeSend ?? false,
    onAdditionsHeld: (held: OrderDetail) => {
      // Pay-before-send: the additions wait for payment, so take it now.
      beforePaymentStatusRef.current = held.status;
      setCheckoutOrder(held);
      paymentDialog.openForOrder(held);
    },
    canCancelOrders,
    canCreateOrders,
    canReopenOrders,
    onHandoverNeedsPayment: () => {
      const current = orderDetail.order;
      if (current) {
        handoverAfterPayRef.current = current.id;
        beforePaymentStatusRef.current = current.status;
        paymentDialog.openForOrder(current);
      }
    },
  });

  const paymentOrder = checkoutOrder ?? orderDetail.order;

  const paymentDialog = usePosPaymentDialog({
    branchId,
    order: paymentOrder,
    acceptsCard: menu?.branch.acceptsCard ?? true,
    canPrint: true,
    onPaymentCaptured: (opts) => {
      const before = beforePaymentStatusRef.current;
      beforePaymentStatusRef.current = null;
      const handoverId = handoverAfterPayRef.current;
      handoverAfterPayRef.current = null;
      const paidOrderBefore = paymentOrder ?? undefined;
      const checkoutId = checkoutOrder?.id;
      const activeBranchId = branchId;
      setCheckoutOrder(null);

      const finish = (updated: OrderDetail | undefined) => {
        if (updated && shouldShowSentToKitchenToast(before, updated.status)) {
          toast.success(t('pos.toast.sentToKitchen', { number: updated.orderNumber }));
        }
        if (updated) {
          orderDetail.announceReleasedAdditions(paidOrderBefore, updated);
        }
        // Printing is the cashier's choice now: only the Pay + print button prints.
        if (updated && opts?.print === true) {
          orderDetail.printReceipt(updated);
        }
        // One flow: paying a ready order from "Picked up"/"Served" finishes the handover too.
        if (updated && handoverId === updated.id && updated.status === 'ready' && orderIsPaid(updated)) {
          void orderDetail.completeHandover(updated).then((done) => {
            if (done) {
              setSelectedOrderId(null);
            }
          });
        }
      };

      if (checkoutId && activeBranchId) {
        void dispatch(
          ordersApi.endpoints.getOrder.initiate(
            { branchId: activeBranchId, orderId: checkoutId },
            { forceRefetch: true },
          ),
        )
          .unwrap()
          .then(finish)
          .catch(() => {});
        return;
      }
      void orderDetail.refetchOrder().then((result) => {
        finish(result.data);
      });
    },
    onDiscarded: () => {
      beforePaymentStatusRef.current = null;
      setCheckoutOrder(null);
    },
    onDismissUnpaid: () => {
      handoverAfterPayRef.current = null;
      const checkoutId = checkoutOrder?.id;
      const activeBranchId = branchId;
      setCheckoutOrder(null);
      if (checkoutId && activeBranchId) {
        void dispatch(
          ordersApi.endpoints.getOrder.initiate(
            { branchId: activeBranchId, orderId: checkoutId },
            { forceRefetch: true },
          ),
        )
          .unwrap()
          .then((updated) => {
            if (updated.status === 'draft') {
              toast.info(t('pos.toast.awaitingPayment', { number: updated.orderNumber }));
            } else if (updated.items.some((item) => item.status === 'awaiting_payment')) {
              toast.info(t('pos.toast.additionsAwaitingPayment', { number: updated.orderNumber }));
            }
          })
          .catch(() => {});
        return;
      }
      void orderDetail.refetchOrder().then((result) => {
        const updated = result.data;
        if (updated?.status === 'draft') {
          toast.info(t('pos.toast.awaitingPayment', { number: updated.orderNumber }));
        }
      });
    },
    uiLocale,
  });

  const onSendToKitchen = useCallback(async () => {
    if (!branchId || !menu) {
      return;
    }
    setSendError(false);
    const body = buildCreateOrderBody(effectiveCart, menu.branch.pagerEnabled);
    if (!body) {
      return;
    }
    if (!isOnline) {
      setSendError(true);
      return;
    }
    const result = await createOrder({
      branchId,
      body,
      idempotencyKey: cart.clientOrderId,
    });
    if ('error' in result) {
      setSendError(true);
      return;
    }
    const order = result.data;
    dispatch(cartActions.clearCartAfterSuccessfulSend());
    if (order.status === 'draft') {
      beforePaymentStatusRef.current = order.status;
      setCheckoutOrder(order);
      paymentDialog.openForOrder(order);
      return;
    }
    toast.success(t('pos.toast.sentToKitchen', { number: order.orderNumber }));
  }, [branchId, cart, createOrder, dispatch, effectiveCart, isOnline, menu, paymentDialog, t]);

  const onRetrySend = useCallback(() => {
    void onSendToKitchen();
  }, [onSendToKitchen]);

  // A product that left the menu while it sat in the cart must be removed before sending.
  const unavailableIds = menu
    ? unavailableProductIds(cart.lines, menu.categories)
    : new Set<string>();

  // While adding to a sent order the panel lists only the new lines, not the normal cart.
  const activeLines = isAddingItems ? additionLines : cart.lines;
  const setLineQuantity = (localId: string, quantity: number) => {
    if (isAddingItems) {
      setAdditionLines((prev) =>
        prev
          .map((row) => (row.localId === localId ? { ...row, quantity } : row))
          .filter((row) => row.quantity > 0),
      );
      return;
    }
    dispatch(cartActions.updateLineQuantity({ localId, quantity }));
  };

  const cartLines = activeLines.map((line) => {
    const menuProduct = productById.get(line.productId);
    const canEdit =
      !isAddingItems && menuProduct !== undefined && menuProduct.modifierGroups.length > 0;
    return {
      localId: line.localId,
      onEdit: canEdit
        ? () => {
            modifierSheet.openForLine(menuProduct, line);
          }
        : undefined,
      editLabel: t('pos.cart.editLine'),
      warning: unavailableIds.has(line.productId) ? t('pos.cart.unavailable') : undefined,
      imageUrl: imageByProductId.get(line.productId) ?? null,
      name: posLocalizedName(line.nameSnapshot, locale, defaultLocale),
      unitPriceLabel: formatMinor(line.unitPriceMinor),
      lineTotalLabel: formatMinor(line.unitPriceMinor * line.quantity),
      quantity: line.quantity,
      modifiers: [
        ...(line.seat ? [{ id: `seat-${line.localId}`, label: line.seat }] : []),
        ...line.modifierIds.map((id) => ({
          id,
          label: posLocalizedName(line.modifierNames[id] ?? { en: id }, locale, defaultLocale),
        })),
      ],
      note: line.note,
      onIncrease: () => {
        setLineQuantity(line.localId, line.quantity + 1);
      },
      onDecrease: () => {
        setLineQuantity(line.localId, line.quantity - 1);
      },
      onRemove: () => {
        setLineQuantity(line.localId, 0);
      },
      decreaseLabel: t('pos.cart.decreaseQty'),
      increaseLabel: t('pos.cart.increaseQty'),
      removeLabel: t('pos.cart.removeLine'),
    };
  });

  // While adding items to a sent order, the cards count the additions, not the cart.
  const stepperLines = isAddingItems ? additionLines : cart.lines;
  const quantities = quantityByProduct(stepperLines);

  const decreaseProduct = (productId: string) => {
    const target = lastLineOfProduct(stepperLines, productId);
    if (!target) {
      return;
    }
    if (isAddingItems) {
      setAdditionLines((prev) =>
        prev
          .map((row) =>
            row.localId === target.localId ? { ...row, quantity: row.quantity - 1 } : row,
          )
          .filter((row) => row.quantity > 0),
      );
      return;
    }
    dispatch(
      cartActions.updateLineQuantity({ localId: target.localId, quantity: target.quantity - 1 }),
    );
  };

  const productTiles = visibleProducts.map((product) => ({
    id: product.id,
    name: posLocalizedName(product.name, locale, defaultLocale),
    priceLabel: formatMinor(product.priceMinor),
    imageUrl: product.imageUrl400,
    hint: product.modifierGroups.length > 0 ? t('pos.catalog.hasOptions') : undefined,
    onPress: () => {
      onProductPress(product);
    },
    stepper: {
      quantity: quantities.get(product.id) ?? 0,
      onDecrease: () => {
        decreaseProduct(product.id);
      },
      decreaseLabel: t('pos.cart.decreaseQty'),
      increaseLabel: t('pos.cart.increaseQty'),
    },
  }));

  const allProductsCount =
    menu?.categories.reduce((sum, category) => sum + category.products.length, 0) ?? 0;
  const categoryTabs = menu
    ? [
        {
          id: ALL_CATEGORIES,
          label: t('pos.catalog.all'),
          countLabel: t('pos.catalog.items', { count: allProductsCount }),
          isActive: selectedCategoryId === ALL_CATEGORIES,
          onSelect: () => {
            setActiveCategoryId(ALL_CATEGORIES);
          },
        },
        ...menu.categories.map((cat) => ({
          id: cat.id,
          label: posLocalizedName(cat.name, locale, defaultLocale),
          countLabel: t('pos.catalog.items', { count: cat.products.length }),
          isActive: cat.id === selectedCategoryId,
          onSelect: () => {
            setActiveCategoryId(cat.id);
          },
        })),
      ]
    : [];

  const sending = createState.isLoading;
  const showOfflineBanner = !isOnline || sendError;
  const { data: tableBills } = useListBillsQuery(
    { branchId: branchId ?? '', tableId: effectiveCart.tableId ?? undefined },
    { skip: !branchId || effectiveCart.orderType !== 'dine_in' || effectiveCart.tableId === null },
  );
  const openTableBills = effectiveCart.orderType === 'dine_in' ? (tableBills ?? []) : [];
  // With two open bills at the table the cashier must say which one this order joins.
  const billNeedsChoice = openTableBills.length > 1 && effectiveCart.billChoice === '';
  const billOptions =
    openTableBills.length === 0
      ? []
      : [
          ...(openTableBills.length === 1 ? [{ value: '', label: t('pos.bills.tableBill') }] : []),
          ...openTableBills.map((b, index) => ({
            value: b.id,
            label: `${b.label ?? t('pos.bills.billNumber', { number: index + 1 })} · ${formatMinor(b.dueMinor, 'total')}`,
          })),
          { value: 'new', label: t('pos.bills.newBill') },
        ];
  const seatOptions = [
    { value: '', label: t('pos.bills.noSeat') },
    ...Array.from({ length: 8 }, (_, index) => {
      const label = t('pos.bills.guest', { number: index + 1 });
      return { value: label, label };
    }),
  ];
  const addOrder = orderDetail.order;
  const addMode = {
    title: addOrder
      ? t('pos.addMode.title', { number: addOrder.orderNumber })
      : t('common.loading'),
    subtitle: addOrder
      ? [
          orderDetail.tableLabel,
          t('pos.addMode.alreadySent', {
            count: addOrder.items.filter((item) => item.status !== 'voided').length,
          }),
        ]
          .filter((part): part is string => part !== null)
          .join(' · ')
      : '',
    backLabel: t('pos.addMode.back'),
    onBack: orderDetail.cancelAddItems,
    printLabel: t('pos.addMode.printTicket'),
    printChecked: printAdditions,
    onPrintChange: (value: boolean) => {
      setPrintAdditionsState(value);
      writePrintAdditions(value);
    },
  };

  // An order that can no longer take additions (paid out, cancelled, gone) ends add mode.
  const addTargetClosed =
    isAddingItems &&
    (orderDetail.orderLoadFailed ||
      (addOrder !== undefined && addOrder.status !== 'placed' && addOrder.status !== 'preparing'));
  useEffect(() => {
    if (addTargetClosed) {
      toast.info(t('pos.addMode.closed'));
      exitAddMode();
    }
  }, [addTargetClosed, exitAddMode, t]);

  const canSend =
    buildCreateOrderBody(effectiveCart, menu?.branch.pagerEnabled ?? false) !== null &&
    unavailableIds.size === 0 &&
    !billNeedsChoice;

  return {
    branchName,
    realtimeBanner: {
      visible: !realtime.isOnline && realtime.state !== 'connecting',
      message: t('pos.realtimeDisconnected'),
    },
    branchSwitcher: {
      branches: branches.map((b) => ({ id: b.id, name: localizedName(b.name, i18n.language) })),
      value: branchId,
      onValueChange: onBranchChangeRequest,
      ariaLabel: t('dashboard.branchSwitcherLabel'),
      placeholder: t('dashboard.selectBranch'),
    },
    lock: {
      label: t('pos.lock.button'),
      onPress: requestLock,
    },
    isLoading,
    isError,
    categoryTabs,
    productTiles,
    search: {
      value: searchQuery,
      onChange: setSearchQuery,
      placeholder: t('pos.catalog.searchPlaceholder'),
      clearLabel: t('pos.catalog.searchClear'),
      noResults: t('pos.catalog.noResults'),
    },
    orderType: effectiveCart.orderType,
    supportsDineIn,
    supportsTakeaway,
    onOrderTypeChange: (type: CartOrderType) => {
      dispatch(cartActions.setOrderType(type));
    },
    seat: cart.seat,
    seatOptions,
    onSeatChange: (value: string) => {
      dispatch(cartActions.setSeat(value));
    },
    billOptions,
    billChoice: effectiveCart.billChoice,
    billNeedsChoice,
    onBillChoiceChange: (value: string) => {
      dispatch(cartActions.setBillChoice(value));
    },
    tableId: effectiveCart.tableId,
    onTableChange: (id: string | null) => {
      dispatch(cartActions.setTableId(id));
    },
    pagerEnabled: menu?.branch.pagerEnabled ?? false,
    pagerNumber: cart.pagerNumber,
    onPagerNumberChange: (value: string) => {
      dispatch(cartActions.setPagerNumber(value));
    },
    customerName: cart.customerName,
    onCustomerNameChange: (value: string) => {
      dispatch(cartActions.setCustomerName(value));
    },
    orderNote: cart.orderNote,
    onOrderNoteChange: (value: string) => {
      dispatch(cartActions.setOrderNote(value));
    },
    tableOptions: tableOptions.map((table) => ({
      id: table.id,
      label: busyTableIds.has(table.id)
        ? t('pos.tableBusyLabel', { label: table.label })
        : table.label,
    })),
    openOrders: {
      isLoading: openOrdersLoading,
      orders: (openOrdersData?.items ?? []).map((order) => {
        const tableLabel = order.tableId !== null ? tableLabelById.get(order.tableId) : undefined;
        return {
          id: order.id,
          code: tableLabel ?? `#${String(order.orderNumber)}`,
          title:
            tableLabel !== undefined
              ? t('pos.result.orderNumber', { number: order.orderNumber })
              : (order.customerName ?? t('pos.result.orderNumber', { number: order.orderNumber })),
          detail: `${t('pos.catalog.items', { count: order.itemCount })} · ${orderMoneyFormatter(order, uiLocale)(order.totalMinor, 'total')}`,
          status: orderStatusBadgeTone(order.status),
          statusLabel:
            order.status === 'draft'
              ? t('pos.awaitingPaymentBadge')
              : t(`pos.orderStatus.${order.status}`),
          onSelect: () => {
            if (isAddingItems) {
              return;
            }
            setSelectedOrderId(order.id);
          },
        };
      }),
      labels: {
        title: t('pos.openOrders.title'),
        empty: t('pos.openOrders.empty'),
      },
    },
    orderDetail: {
      ...orderDetail,
      onPay: () => {
        const current = orderDetail.order;
        if (current) {
          beforePaymentStatusRef.current = current.status;
        }
        paymentDialog.openForOrder(current);
      },
    },
    paymentDialog,
    isAddingItems,
    addMode: isAddingItems ? addMode : null,
    cartLines,
    cartEmpty: activeLines.length === 0,
    totals: isAddingItems ? null : totals,
    taxInclusive: menu?.branch.taxInclusive ?? false,
    formatMinor,
    onSendToKitchen: isAddingItems ? orderDetail.submitAdditions : onSendToKitchen,
    sending: isAddingItems ? orderDetail.addingItems : sending,
    sendDisabled: isAddingItems
      ? orderDetail.addingItems || additionLines.length === 0 || !orderDetail.order
      : sending || !canSend,
    rateStaleMessage:
      menu?.display && isExchangeRateStale(menu.displayRateUpdatedAt, new Date())
        ? t('pos.rateStale')
        : null,
    showOfflineBanner,
    offlineMessage: !isOnline ? t('pos.offline') : t('pos.sendFailed'),
    onRetrySend,
    modifierSheet: {
      ...modifierSheet,
      formatMinor,
      locale,
      defaultLocale,
      validationMessage: t('pos.modifiers.invalid'),
      groupHint: (group: { minSelect: number; maxSelect: number }) => {
        if (group.minSelect >= 1 && group.maxSelect === 1) {
          return t('pos.modifiers.hintRequiredOne');
        }
        if (group.minSelect >= 1) {
          return t('pos.modifiers.hintRequiredRange', {
            min: group.minSelect,
            max: group.maxSelect,
          });
        }
        return group.maxSelect === 1
          ? t('pos.modifiers.hintOptionalOne')
          : t('pos.modifiers.hintOptionalUpTo', { max: group.maxSelect });
      },
      addLabel: modifierSheet.isEditing
        ? t('pos.modifiers.saveChanges')
        : t('pos.modifiers.addToCart'),
      quantityLabel: t('pos.modifiers.quantity'),
      noteLabel: t('pos.modifiers.note'),
      notePlaceholder: t('pos.modifiers.notePlaceholder'),
      decrementLabel: t('pos.cart.decreaseQty'),
      incrementLabel: t('pos.cart.increaseQty'),
    },
    branchSwitchConfirm: {
      open: pendingBranchId !== null,
      title: t('pos.branchSwitch.title'),
      description: t('pos.branchSwitch.description'),
      confirmLabel: t('pos.branchSwitch.confirm'),
      cancelLabel: t('pos.actions.cancel'),
      onConfirm: confirmBranchSwitch,
      onCancel: cancelBranchSwitch,
    },
    labels: {
      cartEyebrow: t('pos.cart.eyebrow'),
      orderType: t('pos.cart.orderType'),
      cartTitle: t('pos.cart.title'),
      cartCount: t('pos.catalog.items', {
        count: activeLines.reduce((sum: number, row) => sum + row.quantity, 0),
      }),
      sendToKitchen: (isAddingItems ? orderDetail.addingItems : sending)
        ? t('pos.sending')
        : isAddingItems
          ? t(menu?.branch.payBeforeSend ? 'pos.addMode.payAndSend' : 'pos.addMode.send', {
              count: additionLines.reduce((sum: number, line) => sum + line.quantity, 0),
            })
          : menu?.branch.payBeforeSend
          ? t('pos.payAndSend')
          : t('pos.sendToKitchen'),
      orderTypeDineIn: t('pos.orderType.dineIn'),
      orderTypeTakeaway: t('pos.orderType.takeaway'),
      table: t('pos.table'),
      bill: t('pos.bills.billLabel'),
      billPlaceholder: t('pos.bills.billPlaceholder'),
      billNeedsChoice: t('pos.bills.billNeedsChoice'),
      guest: t('pos.bills.guestLabel'),
      customer: t('pos.customer'),
      pagerNumber: t('pos.pagerNumber'),
      pagerNumberHint: t('pos.pagerNumberHint'),
      orderNote: t('pos.orderNote'),
      subtotal: t('pos.totals.subtotal'),
      tax: menu?.branch.taxInclusive ? t('pos.totals.taxIncl') : t('pos.totals.tax'),
      total: t('pos.totals.total'),
      loadError: t('pos.loadError'),
      cartEmpty: t('pos.cart.empty'),
      retry: t('pos.retry'),
      loading: t('common.loading'),
      close: t('pos.actions.close'),
    },
  };
}

export type PosPageViewModel = ReturnType<typeof usePosPage>;
