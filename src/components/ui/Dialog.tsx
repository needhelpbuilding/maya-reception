'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import styles from './Dialog.module.css';

/**
 * Modal built on <dialog>: focus is trapped and Escape closes it. Pass
 * onSubmit to make the body a form, so Enter submits and required fields
 * are checked by the browser. When onSubmit returns a promise, the footer is
 * disabled until it settles and a rejection is shown above the buttons.
 */
export default function Dialog({
  open,
  title,
  description,
  onClose,
  onSubmit,
  footer,
  wide,
  children,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  onSubmit?: () => void | Promise<void>;
  footer?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (!open) {
      // Reset for the next time it opens.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('');
      setBusy(false);
    }
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !onSubmit) return;
    setError('');
    const result = onSubmit();
    if (!(result instanceof Promise)) return;
    setBusy(true);
    try {
      await result;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const body = (
    <>
      <header className={styles.head}>
        <div>
          <h2 className={styles.title}>{title}</h2>
          {description && <p className={styles.description}>{description}</p>}
        </div>
        <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div className={styles.body}>
        {children}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      {footer && (
        <footer className={styles.foot} aria-busy={busy || undefined}>
          <fieldset className={styles.footSet} disabled={busy}>
            {footer}
          </fieldset>
        </footer>
      )}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      data-wide={wide || undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open &&
        (onSubmit ? (
          <form className={styles.inner} onSubmit={submit}>
            {body}
          </form>
        ) : (
          <div className={styles.inner}>{body}</div>
        ))}
    </dialog>
  );
}
