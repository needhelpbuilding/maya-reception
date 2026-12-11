'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from '@/components/ui/Icon';
import { useHospital } from '@/lib/HospitalContext';
import styles from './Shell.module.css';

type Hit = { key: string; title: string; meta: string; href: string };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** Finds patients by name, phone or MH id, and bookings by reference. */
export default function GlobalSearch() {
  const router = useRouter();
  const { patients, appointments } = useHospital();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const hits = useMemo<Hit[]>(() => {
    const term = norm(q);
    if (term.length < 2) return [];
    const ps: Hit[] = patients
      .filter((p) => norm(`${p.full_name}${p.phone}${p.patient_id_display}`).includes(term))
      .slice(0, 5)
      .map((p) => ({
        key: p.id,
        title: p.full_name,
        meta: `${p.patient_id_display} · ${p.phone}`,
        href: `/patients?q=${encodeURIComponent(p.patient_id_display)}`,
      }));
    const as: Hit[] = appointments
      .filter((a) => norm(a.booking_ref).includes(term))
      .slice(0, 3)
      .map((a) => ({
        key: a.id,
        title: `${a.booking_ref} · ${a.patient_name}`,
        meta: `${a.doctor_name} · ${a.appointment_date} ${a.time_slot}`,
        href: `/appointments?q=${encodeURIComponent(a.booking_ref)}&date=${a.appointment_date}`,
      }));
    return [...ps, ...as];
  }, [q, patients, appointments]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    setQ('');
    router.push(href);
  };

  const showList = open && q.trim().length >= 2;

  return (
    <div ref={rootRef} className={styles.globalSearch}>
      <Icon name="search-toolbar" />
      <input
        type="search"
        role="combobox"
        aria-label="Search patients"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-activedescendant={showList && hits[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder="Search patients…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(hits.length - 1, a + 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
          else if (e.key === 'Escape') setOpen(false);
          else if (e.key === 'Enter') {
            if (hits[active]) go(hits[active].href);
            else if (q.trim()) go(`/patients?q=${encodeURIComponent(q.trim())}`);
          } else return;
          e.preventDefault();
        }}
      />
      {showList && (
        <ul id={`${id}-list`} role="listbox" className={styles.searchList}>
          {hits.length === 0 && <li className={styles.searchEmpty}>No patient or booking matches “{q.trim()}”.</li>}
          {hits.map((h, i) => (
            <li
              key={h.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={styles.searchHit}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => go(h.href)}
            >
              <span className={styles.searchTitle}>{h.title}</span>
              <span className={styles.searchMeta}>{h.meta}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
