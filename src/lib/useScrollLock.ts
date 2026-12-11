import { useEffect } from "react";

let locks = 0;
let saved: { html: string; body: string; overscroll: string; padding: string } | null = null;

/**
 * Stops the page itself from scrolling while `active`. Counts nested locks, and
 * pads the body by the scrollbar's width so the layout does not jump.
 */
export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    const body = document.body;
    if (locks++ === 0) {
      saved = {
        html: html.style.overflow,
        body: body.style.overflow,
        overscroll: html.style.overscrollBehavior,
        padding: body.style.paddingRight,
      };
      const bar = window.innerWidth - html.clientWidth;
      html.style.overflow = "hidden";
      body.style.overflow = "hidden";
      html.style.overscrollBehavior = "none";
      if (bar > 0) body.style.paddingRight = `${bar}px`;
    }
    return () => {
      if (--locks === 0 && saved) {
        html.style.overflow = saved.html;
        body.style.overflow = saved.body;
        html.style.overscrollBehavior = saved.overscroll;
        body.style.paddingRight = saved.padding;
        saved = null;
      }
    };
  }, [active]);
}
