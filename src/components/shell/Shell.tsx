'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import Icon from '@/components/ui/Icon';
import { useHospital } from '@/lib/HospitalContext';
import GlobalSearch from './GlobalSearch';
import { EMERGENCY_PHONE, NAV, navIcon } from './nav';
import styles from './Shell.module.css';
import emblem from '../../../public/White Caduceus Laurel Monogram.png';

function Brand() {
  return (
    <Link href="/overview" className={styles.brand} aria-label="Maya Hospital reception, overview">
      <Image src={emblem} alt="" width={52} height={60} className={styles.emblem} priority />
      <span>
        <span className={styles.wordmark}>Maya Hospital</span>
        <span className={styles.wordmarkSub}>Reception</span>
      </span>
    </Link>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { ready } = useHospital();
  const [menuOpen, setMenuOpen] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    // The date is the browser's, so it is set after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <div className={styles.frame}>
      <div className={styles.mobileBar}>
        <Brand />
        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={menuOpen}
          aria-controls="reception-nav"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>

      <aside id="reception-nav" className={styles.nav} data-open={menuOpen || undefined}>
        <div className={styles.navBrand}>
          <Brand />
        </div>
        <nav aria-label="Reception">
          <ul className={styles.navList}>
            {NAV.map((item) => {
              const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link href={item.href} className={styles.navItem} aria-current={active ? 'page' : undefined}>
                    <Icon name={navIcon(item.icon, !!active)} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className={styles.navFoot}>
          <a href={`tel:+91${EMERGENCY_PHONE}`} className={styles.emergency}>
            <Icon name="nav-phone" />
            <span>
              <span className={styles.emergencyLabel}>Emergency desk</span>
              <span className={styles.emergencyNumber}>{EMERGENCY_PHONE}</span>
            </span>
          </a>
          <p className={styles.staff}>Reception desk</p>
        </div>
      </aside>
      {menuOpen && <button type="button" className={styles.scrim} aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

      <div className={styles.main}>
        <header className={styles.toolbar}>
          <p className={styles.date}>
            {now
              ? now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              : ' '}
          </p>
          <GlobalSearch />
        </header>
        <main className={styles.workspace}>{ready ? children : <div className={styles.loading} aria-busy="true" />}</main>
      </div>
    </div>
  );
}
