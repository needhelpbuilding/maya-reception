'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { isConfigured, supabase } from '@/lib/supabase';
import { LoginScreen, MfaEnrollScreen, MfaVerifyScreen, NotStaffScreen, StatusScreen } from './AuthScreens';
import { useIdleSignOut } from './useIdleSignOut';

type Phase = 'loading' | 'offline' | 'signedOut' | 'enroll' | 'verify' | 'notStaff' | 'ready';

interface Staff {
  email: string;
  name: string;
  signOut: () => Promise<void>;
}

const StaffContext = createContext<Staff | null>(null);

/** The signed-in reception user. Only available inside the gate. */
export function useStaff(): Staff {
  const staff = useContext(StaffContext);
  if (!staff) throw new Error('useStaff must be used inside ReceptionGate');
  return staff;
}

/**
 * Reception gate: email and password, then a code from an authenticator app.
 *
 * These steps only decide which screen to show. The real protection is in
 * Postgres: every table needs a reception_users row AND a session verified
 * with the authenticator (aal2), so changing this page in the browser, or
 * calling the API directly with curl, reads and writes nothing.
 * Nothing here renders the desk until both checks pass.
 */
export default function ReceptionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(isConfigured ? 'loading' : 'offline');
  const [staff, setStaff] = useState<{ email: string; name: string }>({ email: '', name: '' });

  const evaluate = useCallback(async () => {
    const auth = supabase().auth;
    const { data: userData } = await auth.getUser(); // validated by the server, not just read from storage
    const user = userData.user;
    if (!user) {
      setPhase('signedOut');
      return;
    }

    const { data: row, error } = await supabase()
      .from('reception_users')
      .select('full_name, email')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error || !row) {
      setPhase('notStaff');
      return;
    }
    setStaff({ email: row.email ?? user.email ?? '', name: row.full_name ?? '' });

    const { data: aal } = await auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') setPhase('ready');
    else if (aal?.nextLevel === 'aal2') setPhase('verify');
    else setPhase('enroll');
  }, []);

  const signOut = useCallback(async () => {
    await supabase().auth.signOut({ scope: 'local' });
    setStaff({ email: '', name: '' });
    setPhase('signedOut');
  }, []);

  useEffect(() => {
    if (!isConfigured) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial auth check
    evaluate();
    const { data } = supabase().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setPhase('signedOut');
    });
    return () => data.subscription.unsubscribe();
  }, [evaluate]);

  useIdleSignOut(phase === 'ready' || phase === 'verify' || phase === 'enroll', signOut);

  switch (phase) {
    case 'offline':
      return (
        <StatusScreen
          title="Not connected"
          body="Supabase is not configured for this site. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        />
      );
    case 'loading':
      return <StatusScreen title="Checking your session" body="One moment…" />;
    case 'signedOut':
      return <LoginScreen onSignedIn={evaluate} />;
    case 'notStaff':
      return <NotStaffScreen onSignOut={signOut} />;
    case 'enroll':
      return <MfaEnrollScreen onVerified={evaluate} onSignOut={signOut} />;
    case 'verify':
      return <MfaVerifyScreen onVerified={evaluate} onSignOut={signOut} />;
    case 'ready':
      return <StaffContext.Provider value={{ ...staff, signOut }}>{children}</StaffContext.Provider>;
  }
}
