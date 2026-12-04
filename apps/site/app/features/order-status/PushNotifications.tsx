import { Button } from '@app/ui';

import type { OrderStatusCopy } from './content.js';
import type { PushState } from './use-push-notifications.js';

export function PushNotifications({
  copy,
  state,
  onEnable,
  onDisable,
  disableFailed = false,
}: {
  copy: OrderStatusCopy['push'];
  state: PushState;
  onEnable: () => void;
  onDisable?: () => void;
  disableFailed?: boolean;
}) {
  return (
    <div data-slot="enable-notifications" hidden={state === 'hidden'}>
      {state === 'ready' || state === 'busy' || state === 'error' ? (
        <div className="flex flex-col gap-2">
          <Button size="touch" variant="secondary" onClick={onEnable} disabled={state === 'busy'}>
            {copy.enable}
          </Button>
          {state === 'error' ? (
            <p role="alert" className="text-sm">
              {copy.error}
            </p>
          ) : null}
        </div>
      ) : null}
      {state === 'enabled' ? (
        <div className="flex flex-col items-center gap-1">
          <p role="status" className="text-sm font-semibold">
            {copy.enabled}
          </p>
          {onDisable ? (
            <Button size="sm" variant="ghost" className="text-current" onClick={onDisable}>
              {copy.disable}
            </Button>
          ) : null}
          {disableFailed ? (
            <p role="alert" className="text-sm">
              {copy.disableError}
            </p>
          ) : null}
        </div>
      ) : null}
      {state === 'blocked' ? <p className="text-sm">{copy.blocked}</p> : null}
      {state === 'iosInstall' ? (
        <section className="rounded-lg border border-current/20 p-4 text-start text-sm">
          <h2 className="mb-2 font-semibold">{copy.iosTitle}</h2>
          <ol className="list-decimal space-y-1 ps-5">
            {copy.iosSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="mt-2">{copy.iosAfter}</p>
        </section>
      ) : null}
    </div>
  );
}
