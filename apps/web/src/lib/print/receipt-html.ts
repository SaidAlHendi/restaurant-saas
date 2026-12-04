import type { OrderDetail, Payment, PosMenuPayload } from '@app/shared';

import type { CashLabels, MoneyFormatter } from '../money.js';

import { escapeHtml } from './escape-html.js';
import { formatPrintDateTime } from './print-document.js';
import { activeOrderItems } from './kitchen-addition-diff.js';
import { formatOrderMetaLine, renderReceiptItemLinesHtml } from './print-label.utils.js';

export type ReceiptPrintLabels = {
  subtotal: string;
  tax: string;
  taxInclusiveSuffix: string;
  total: string;
  orderNumber: string;
  dineIn: string;
  takeaway: string;
  pager?: string;
  statusQrCaption?: string;
  paymentMethodCash: string;
  paymentMethodCard: string;
  paymentMethodOther: string;
  tendered: string;
  change: string;
};

export type ReceiptPrintContext = {
  order: OrderDetail;
  menu: PosMenuPayload;
  tableLabel: string | null;
  locale: string;
  fallbackLocale: string;
  formatMinor: MoneyFormatter;
  /** Cash handed over and change for a payment, already formatted. */
  cashLabels: (payment: Payment) => CashLabels;
  printedAt: Date;
  /** QR of the customer's order-status page, as a data URL; null prints none. */
  statusQrDataUrl?: string | null;
  labels: ReceiptPrintLabels;
};

function paymentMethodLabel(payment: Payment, labels: ReceiptPrintLabels): string {
  if (payment.method === 'cash') {
    return labels.paymentMethodCash;
  }
  if (payment.method === 'card') {
    return labels.paymentMethodCard;
  }
  return labels.paymentMethodOther;
}

function renderPaymentsHtml(
  payments: Payment[],
  labels: ReceiptPrintLabels,
  formatMinor: MoneyFormatter,
  cashLabels: (payment: Payment) => CashLabels,
): string {
  if (payments.length === 0) {
    return '';
  }
  return payments
    .map((payment) => {
      const method = escapeHtml(paymentMethodLabel(payment, labels));
      const amount = escapeHtml(formatMinor(payment.amountMinor, 'total'));
      const lines = [`<div class="line"><span>${method}</span><span class="num">${amount}</span></div>`];
      const cash = cashLabels(payment);
      if (cash.tendered !== null) {
        lines.push(
          `<div class="line"><span>${escapeHtml(labels.tendered)}</span><span class="num">${escapeHtml(cash.tendered)}</span></div>`,
        );
      }
      if (cash.change !== null) {
        lines.push(
          `<div class="line"><span>${escapeHtml(labels.change)}</span><span class="num">${escapeHtml(cash.change)}</span></div>`,
        );
      }
      return lines.join('');
    })
    .join('<hr />');
}

export function renderReceiptHtml(ctx: ReceiptPrintContext): string {
  const { order, menu, tableLabel, locale, fallbackLocale, formatMinor, cashLabels, printedAt, labels } =
    ctx;
  const statusQr = ctx.statusQrDataUrl
    ? `<div class="status-qr"><img src="${escapeHtml(ctx.statusQrDataUrl)}" alt="" />` +
      `<div>${escapeHtml(labels.statusQrCaption ?? '')}</div></div>`
    : '';
  const orgName = escapeHtml(menu.org.name);
  const branchName = escapeHtml(menu.branch.name);
  const address =
    menu.branch.address !== null && menu.branch.address.length > 0
      ? `<div class="meta">${escapeHtml(menu.branch.address)}</div>`
      : '';
  const customHeader =
    menu.branch.receiptHeader !== null && menu.branch.receiptHeader.length > 0
      ? `<div class="meta bold">${escapeHtml(menu.branch.receiptHeader)}</div>`
      : '';
  const footer =
    menu.branch.receiptFooter !== null && menu.branch.receiptFooter.length > 0
      ? `<div class="foot">${escapeHtml(menu.branch.receiptFooter)}</div>`
      : '';

  const items = activeOrderItems(order);
  const itemHtml = renderReceiptItemLinesHtml(items, locale, fallbackLocale, formatMinor);
  const meta = escapeHtml(formatOrderMetaLine(order, tableLabel, labels));
  const timeLabel = escapeHtml(
    formatPrintDateTime({
      date: printedAt,
      timeZone: menu.branch.timezone,
      locale,
    }),
  );
  const orderNo = escapeHtml(labels.orderNumber);
  const taxLabel =
    menu.branch.taxInclusive && labels.taxInclusiveSuffix.length > 0
      ? `${labels.tax} ${labels.taxInclusiveSuffix}`
      : labels.tax;

  const itemsBlock = `<div class="items">${itemHtml}</div>`;
  const payments = renderPaymentsHtml(order.payments, labels, formatMinor, cashLabels);
  const paymentsBlock = payments.length > 0 ? `<div class="pay">${payments}</div>` : '';

  return `
<div class="rcpt">
<header class="head">
<h1>${orgName}</h1>
<div class="meta">${branchName}</div>
${address}
${customHeader}
</header>
<div class="order-no">${orderNo}</div>
<div class="when"><span>${timeLabel}</span><span>${meta}</span></div>
<hr class="solid" />
${itemsBlock}
<hr class="solid" />
<div class="sums">
<div class="line"><span>${escapeHtml(labels.subtotal)}</span><span class="num">${escapeHtml(formatMinor(order.subtotalMinor))}</span></div>
<div class="line"><span>${escapeHtml(taxLabel)}</span><span class="num">${escapeHtml(formatMinor(order.taxMinor))}</span></div>
</div>
<div class="grand"><span>${escapeHtml(labels.total)}</span><span class="num">${escapeHtml(formatMinor(order.totalMinor, 'total'))}</span></div>
${paymentsBlock}
${statusQr}
${footer}
<div class="cut"></div>
</div>
`;
}
