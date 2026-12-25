import type { ReactNode } from 'react';
import { Button } from './Button.js';

/** One look for every empty and error state. */
export function Notice(props: { title: string; children?: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="font-semibold">{props.title}</p>
      {props.children && <p className="mt-1 text-muted">{props.children}</p>}
      {props.action && (
        <Button onClick={props.onAction} className="mt-4">
          {props.action}
        </Button>
      )}
    </div>
  );
}
