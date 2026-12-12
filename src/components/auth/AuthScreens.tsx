"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { useScrollLock } from "@/lib/useScrollLock";
import styles from "./Login.module.css";

const isOtp = (code: string) => /^\d{6}$/.test(code);

/** Public site of the hospital, linked under the sign-in card. */
const HOSPITAL_SITE = "https://mayahospital.care";

/* ---------- Card frame shared by every sign-in screen ---------- */

function AuthCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useScrollLock();
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
  }, []);
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <div className={styles.card}>
          <div className={styles.brand}>
            <img className={styles.emblem} src="/brand/maya-emblem.png" alt="" width={54} height={62} />
            <p className={styles.wordmark}>
              <span className={styles.wordmarkTitle}>Maya Hospital Reception</span>
              <span className={styles.wordmarkSub}>MAYA HOSPITAL AND MULTISPECIALITY CENTRE</span>
            </p>
          </div>
          <h1 ref={headingRef} className={styles.title} tabIndex={-1}>
            {title}
          </h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          {children}
        </div>
      </main>
      <p className={styles.footer}>
        <a href={HOSPITAL_SITE}>← Back to mayahospital.care</a>
      </p>
    </div>
  );
}

function Submit({ busy, disabled, children, busyText }: { busy: boolean; disabled?: boolean; children: ReactNode; busyText: string }) {
  return (
    <button type="submit" className={`${styles.submit}`} disabled={busy || disabled} aria-busy={busy || undefined}>
      {busy && <span className={styles.spinner} aria-hidden="true" />}
      {busy ? busyText : children}
    </button>
  );
}

/* ---------- Email and password ---------- */

const LOCK_KEY = "maya-reception-login-failures";

/** Local back-off after repeated failures (Supabase also rate-limits server-side). */
function readFailures(): { n: number; until: number } {
  try {
    return JSON.parse(sessionStorage.getItem(LOCK_KEY) ?? "") as { n: number; until: number };
  } catch {
    return { n: 0, until: 0 };
  }
}

export function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    const tick = () => setWait(Math.max(0, Math.ceil((readFailures().until - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const errors = {
    email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()),
    password: password.length < 8,
  };
  const bad = (k: keyof typeof errors) => tried && errors[k];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || wait > 0) return;
    if (errors.email || errors.password) {
      setTried(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    setBusy(true);
    setError("");
    const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (err) {
      const f = readFailures();
      const n = f.n + 1;
      const until = n >= 5 ? Date.now() + Math.min(15 * 60, 30 * 2 ** (n - 5)) * 1000 : 0;
      sessionStorage.setItem(LOCK_KEY, JSON.stringify({ n, until }));
      setPassword("");
      // Same message for every failure: never reveal whether the email exists.
      setError(
        err.status === 429
          ? "Too many attempts. Please wait a few minutes and try again."
          : "That email and password do not match a reception account.",
      );
      return;
    }
    sessionStorage.removeItem(LOCK_KEY);
    setPassword("");
    onSignedIn();
  };

  return (
    <AuthCard title="Reception sign in" subtitle="Appointments, patients, admissions and billing.">
      <form className={styles.form} onSubmit={submit} noValidate>
        <label htmlFor="login-email" className={styles.label}>
          Email
        </label>
        <div className={styles.inputWrap}>
          <input
            id="login-email"
            className={styles.input}
            type="email"
            inputMode="email"
            autoComplete="username"
            spellCheck={false}
            maxLength={254}
            placeholder="name@mayahospital.care"
            value={email}
            aria-invalid={bad("email") || undefined}
            aria-describedby={bad("email") ? "login-email-error" : undefined}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {bad("email") && (
          <p id="login-email-error" className={styles.fieldError}>
            Enter the email address of your reception account.
          </p>
        )}

        <label htmlFor="login-password" className={styles.label}>
          Password
        </label>
        <div className={styles.inputWrap}>
          <input
            id="login-password"
            className={`${styles.input} ${styles.withToggle}`}
            type={show ? "text" : "password"}
            autoComplete="current-password"
            maxLength={128}
            placeholder="Your password"
            value={password}
            aria-invalid={bad("password") || undefined}
            aria-describedby={bad("password") ? "login-password-error" : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className={`${styles.toggle}`}
            aria-label={show ? "Hide password" : "Show password"}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
          >
            {show ? "Hide" : "Show"}
          </button>
        </div>
        {bad("password") && (
          <p id="login-password-error" className={styles.fieldError}>
            Passwords are at least 8 characters.
          </p>
        )}

        {error && (
          <p className={styles.alert} role="alert">
            {error}
          </p>
        )}
        {wait > 0 && (
          <p className={styles.alert} role="status">
            Too many failed attempts. Try again in {wait}s.
          </p>
        )}

        <Submit busy={busy} disabled={wait > 0} busyText="Signing in…">
          Sign in
        </Submit>
      </form>
    </AuthCard>
  );
}

/* ---------- Authenticator: first-time setup ---------- */

export function MfaEnrollScreen({ onVerified, onSignOut }: { onVerified: () => void; onSignOut: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const auth = supabase().auth;
      // Clear half-finished enrolments from earlier attempts.
      const { data: list } = await auth.mfa.listFactors();
      for (const f of list?.all ?? []) {
        if (f.status === "unverified") await auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: err } = await auth.mfa.enroll({ factorType: "totp", friendlyName: `Reception ${new Date().toISOString()} ${Math.random().toString(36).slice(2, 6)}` });
      if (!live) return;
      if (err || !data) {
        setError("Could not start authenticator setup. Sign out and try again.");
        return;
      }
      // supabase-js returns "data:image/svg+xml;utf-8,<raw svg>"; encode the SVG so
      // characters like "#" cannot cut the data URL short.
      const raw = data.totp.qr_code.replace(/^data:image\/svg\+xml;utf-?8,/, "");
      const qr = raw.startsWith("<") ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw)}` : data.totp.qr_code;
      setFactor({ id: data.id, qr, secret: data.totp.secret });
    })();
    return () => {
      live = false;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!factor || busy) return;
    if (!isOtp(code)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: err } = await supabase().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (err) {
      setCode("");
      setError("That code did not work. Codes change every 30 seconds — try the current one.");
      return;
    }
    onVerified();
  };

  return (
    <AuthCard
      title="Set up two-step verification"
      subtitle="Scan this with Google Authenticator or Microsoft Authenticator, then enter the 6-digit code it shows."
    >
      <div className={styles.qrRow}>
        <div className={styles.qrBox}>
          {factor ? <img src={factor.qr} alt="Authenticator setup QR code" width={180} height={180} /> : <span className={styles.qrWait} />}
        </div>
        {showSecret && factor ? (
          <p className={styles.secret}>{factor.secret}</p>
        ) : (
          <button type="button" className={`${styles.linkBtn}`} onClick={() => setShowSecret(true)}>
            Can’t scan? Show the setup key
          </button>
        )}
      </div>
      <form className={styles.form} onSubmit={submit} noValidate>
        <OtpField code={code} setCode={setCode} error={error} />
        <Submit busy={busy} disabled={!factor} busyText="Checking…">
          Verify and continue
        </Submit>
      </form>
      <button type="button" className={`${styles.secondary}`} onClick={onSignOut}>
        Sign out
      </button>
    </AuthCard>
  );
}

/* ---------- Authenticator: every sign-in ---------- */

export function MfaVerifyScreen({ onVerified, onSignOut }: { onVerified: () => void; onSignOut: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!isOtp(code)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError("");
    const auth = supabase().auth;
    const { data } = await auth.mfa.listFactors();
    const factor = data?.totp?.[0];
    if (!factor) {
      setBusy(false);
      setError("No authenticator is set up on this account.");
      return;
    }
    const { error: err } = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (err) {
      setCode("");
      setError("That code did not work. Codes change every 30 seconds — try the current one.");
      return;
    }
    onVerified();
  };

  return (
    <AuthCard title="Two-step verification" subtitle="Enter the 6-digit code from your authenticator app.">
      <form className={styles.form} onSubmit={submit} noValidate>
        <OtpField code={code} setCode={setCode} error={error} autoFocus />
        <Submit busy={busy} busyText="Checking…">
          Verify
        </Submit>
      </form>
      <button type="button" className={`${styles.secondary}`} onClick={onSignOut}>
        Sign out
      </button>
    </AuthCard>
  );
}

function OtpField({ code, setCode, error, autoFocus }: { code: string; setCode: (v: string) => void; error: string; autoFocus?: boolean }) {
  return (
    <>
      <label htmlFor="otp" className={styles.label}>
        Authentication code
      </label>
      <div className={styles.inputWrap}>
        <input
          id="otp"
          className={`${styles.input} ${styles.otp}`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          autoFocus={autoFocus}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? "otp-error" : undefined}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
      </div>
      {error && (
        <p id="otp-error" className={styles.alert} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/* ---------- Not an admin ---------- */

export function NotStaffScreen({ onSignOut }: { onSignOut: () => void }) {
  return (
    <AuthCard title="No access" subtitle="This account is not set up for the reception desk. Ask the hospital administrator to add you as reception staff.">
      <button type="button" className={`${styles.submit}`} onClick={onSignOut}>
        Sign out
      </button>
    </AuthCard>
  );
}

/* ---------- Plain status screen ---------- */

export function StatusScreen({ title, body }: { title: string; body: string }) {
  return <AuthCard title={title} subtitle={body} />;
}
