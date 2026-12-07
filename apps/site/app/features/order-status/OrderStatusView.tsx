import { Link } from 'react-router';

import { Button } from '@app/ui';

import { PushNotifications } from './PushNotifications.js';
import type { useOrderStatusPage } from './use-order-status-page.js';

export type OrderStatusViewProps = ReturnType<typeof useOrderStatusPage>;

const STEP_BAR = { done: 'bg-current', current: 'bg-current', todo: 'bg-current opacity-20' };

export function OrderStatusView({
  copy,
  languageHref,
  message,
  offline,
  order,
  soundOn,
  onEnableSound,
  pushState,
  onEnablePush,
  onDisablePush,
  pushDisableFailed,
}: OrderStatusViewProps) {
  const ready = order?.ready === true;
  return (
    <div
      className={`min-h-[100dvh] ${ready ? 'bg-success text-success-foreground' : 'bg-background text-foreground'}`}
      data-ready={ready}
    >
      <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-6 text-center">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold">{order?.branchName ?? copy.title}</h1>
          <Button asChild variant="ghost" size="sm" className="text-current">
            <Link to={languageHref} replace>
              {copy.otherLanguage}
            </Link>
          </Button>
        </div>

        {message !== null ? (
          <p role="status" className="py-16 text-lg">
            {message}
          </p>
        ) : null}

        {order !== null ? (
          <>
            <div>
              <p className="text-sm">{copy.pickupNumber}</p>
              <p className="text-8xl font-bold tabular-nums leading-tight" data-testid="pickup-number">
                {order.pickupNumber}
              </p>
              <p className="text-sm">{order.orderNumber}</p>
            </div>

            <p role="status" aria-live="polite" className="text-2xl font-semibold">
              {order.headline}
            </p>

            {order.steps !== null ? (
              <ol aria-label={copy.stepsLabel} className="grid grid-cols-4 gap-2">
                {order.steps.map((step) => (
                  <li
                    key={step.label}
                    data-state={step.state}
                    aria-current={step.state === 'current' ? 'step' : undefined}
                    className="flex flex-col gap-2 text-xs data-[state=current]:font-bold"
                  >
                    <span aria-hidden className={`h-2 rounded-full ${STEP_BAR[step.state]}`} />
                    {step.label}
                  </li>
                ))}
              </ol>
            ) : null}

            {order.showSoundButton ? (
              <Button size="touch" variant="secondary" onClick={onEnableSound} disabled={soundOn}>
                {soundOn ? copy.soundOn : copy.enableSound}
              </Button>
            ) : null}

            <PushNotifications
              copy={copy.push}
              state={pushState}
              onEnable={onEnablePush}
              onDisable={onDisablePush}
              disableFailed={pushDisableFailed}
            />

            <section className="text-start">
              <h2 className="mb-2 text-sm font-semibold">{copy.items}</h2>
              <ul className="divide-y divide-current/20 border-y border-current/20">
                {order.items.map((item) => (
                  <li key={item.key} className="flex gap-3 py-2">
                    <span className="tabular-nums">{item.quantity}</span>
                    <span>{item.name}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : null}

        {offline ? (
          <p role="alert" className="text-sm">
            {copy.offline}
          </p>
        ) : null}
      </main>
    </div>
  );
}
