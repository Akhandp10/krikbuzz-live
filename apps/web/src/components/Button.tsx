import type { ButtonHTMLAttributes } from 'react';

export function Button({ className = '', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`min-h-11 cursor-pointer rounded-md bg-marigold px-5 font-semibold text-marigold-ink disabled:cursor-default disabled:opacity-60 ${className}`}
      {...props}
    />
  );
}
