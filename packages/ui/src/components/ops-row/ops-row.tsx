import type * as React from 'react';
import { ChevronRightIcon } from 'lucide-react';

import { cn } from '../../lib/cn.js';

export interface OpsRowProps extends Omit<React.ComponentProps<'div'>, 'title'> {
  icon: React.ReactNode;
  title: React.ReactNode;
  hint?: React.ReactNode;
  /** Number, text or a Badge. */
  value?: React.ReactNode;
  /** Marks a row that opens something. The caller wraps it in a link with the `group` class. */
  interactive?: boolean;
}

/** Icon, title with hint and a trailing value (live operations list). */
export function OpsRow({
  icon,
  title,
  hint,
  value,
  interactive = false,
  className,
  ...props
}: OpsRowProps) {
  return (
    <div
      data-slot="ops-row"
      className={cn(
        'flex items-center gap-3 border-b py-3 last:border-b-0',
        interactive && 'bg-primary/10 group-hover:bg-primary/20 rounded-md px-2 transition-colors',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-2/10 text-accent-2 [&_svg]:size-[1.0625rem]"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold">{title}</span>
        {hint ? (
          <span
            className={cn(
              'truncate text-xs',
              interactive ? 'text-foreground/80' : 'text-muted-foreground',
            )}
          >
            {hint}
          </span>
        ) : null}
      </span>
      {value !== undefined ? <span className="text-sm font-bold tabular-nums">{value}</span> : null}
      {interactive ? (
        <ChevronRightIcon
          data-slot="ops-row-chevron"
          className="text-primary size-4 shrink-0 rtl:rotate-180"
          aria-hidden
        />
      ) : null}
    </div>
  );
}
