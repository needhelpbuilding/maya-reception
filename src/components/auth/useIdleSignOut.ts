import { useEffect, useRef } from "react";

const IDLE_MS = 15 * 60 * 1000;
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/** Sign out after 15 minutes with no keyboard, mouse or touch activity. */
export function useIdleSignOut(active: boolean, signOut: () => void) {
  const last = useRef(0);

  useEffect(() => {
    if (!active) return;
    last.current = Date.now();
    const bump = () => {
      last.current = Date.now();
    };
    EVENTS.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const id = window.setInterval(() => {
      if (Date.now() - last.current > IDLE_MS) signOut();
    }, 15_000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(id);
    };
  }, [active, signOut]);
}
