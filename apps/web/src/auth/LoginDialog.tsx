import type { AuthResponse } from '@krikbuzz/shared';
import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { login, signup } from '../api.js';
import { Button } from '../components/Button.js';

function Field({ label, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="font-semibold">{label}</span>
      {hint && <span className="text-sm text-muted"> {hint}</span>}
      <input {...input} required className="mt-1 block min-h-11 w-full rounded-md border border-muted bg-page px-3" />
    </label>
  );
}

export function LoginDialog(props: { onClose: () => void; onDone: (session: AuthResponse) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // showModal() gives us the focus trap, Escape and returning focus afterwards.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    setError(null);
    try {
      const credentials = { email: value('email'), password: value('password') };
      props.onDone(await (mode === 'signup' ? signup({ ...credentials, name: value('name') }) : login(credentials)));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={props.onClose}
      aria-labelledby="login-title"
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl bg-card p-5 text-ink backdrop:bg-black/60"
    >
      <h2 id="login-title" className="font-score text-2xl font-bold">
        {mode === 'signup' ? 'Join to play along' : 'Welcome back'}
      </h2>
      <p className="mt-1 text-muted">Watching never needs an account. Predicting and chatting do.</p>
      <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-3">
        {mode === 'signup' && <Field label="Name" hint="(others see this)" name="name" autoComplete="nickname" maxLength={50} />}
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field
          label="Password"
          hint={mode === 'signup' ? '(at least 8 characters)' : undefined}
          name="password"
          type="password"
          minLength={mode === 'signup' ? 8 : undefined}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
        />
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Log in'}
        </Button>
      </form>
      <div className="mt-3 flex justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'signup' ? 'login' : 'signup');
            setError(null);
          }}
          className="min-h-11 cursor-pointer underline"
        >
          {mode === 'signup' ? 'I have an account' : 'Create an account'}
        </button>
        <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 cursor-pointer underline">
          Not now
        </button>
      </div>
    </dialog>
  );
}
