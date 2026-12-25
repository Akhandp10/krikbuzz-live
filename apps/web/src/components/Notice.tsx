import type { ReactNode } from 'react';

/** One look for every empty and error state. */
export function Notice(props: { title: string; children?: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="font-semibold">{props.title}</p>
      {props.children && <p className="mt-1 text-muted">{props.children}</p>}
      {props.action && (
        <button
          type="button"
          onClick={props.onAction}
          className="mt-4 min-h-11 cursor-pointer rounded-md bg-marigold px-5 font-semibold text-marigold-ink"
        >
          {props.action}
        </button>
      )}
    </div>
  );
}
