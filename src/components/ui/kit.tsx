import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import Icon, { type IconName } from './Icon';
import ui from './ui.module.css';

type Variant = 'primary' | 'soft' | 'ghost' | 'danger';

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

function buttonClass(variant: Variant, small?: boolean, className?: string) {
  return cx(ui.button, ui[variant], small && ui.small, className);
}

export function Button({
  variant = 'soft',
  icon,
  small,
  className,
  children,
  ...rest
}: ComponentProps<'button'> & { variant?: Variant; icon?: IconName; small?: boolean }) {
  return (
    <button type="button" className={buttonClass(variant, small, className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant = 'soft',
  icon,
  small,
  className,
  children,
  ...rest
}: ComponentProps<typeof Link> & { variant?: Variant; icon?: IconName; small?: boolean }) {
  return (
    <Link className={buttonClass(variant, small, className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  );
}

export function IconButton({
  icon,
  label,
  tone,
  ...rest
}: ComponentProps<'button'> & { icon: IconName; label: string; tone?: 'danger' }) {
  return (
    <button type="button" className={ui.iconButton} aria-label={label} title={label} data-tone={tone} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className={ui.head}>
      <h1 className={ui.title}>{title}</h1>
      {children && <div className={ui.actions}>{children}</div>}
    </header>
  );
}

export type MetricTone = '1' | '2' | '3' | '4' | 'soft';

export function Metrics({ items }: { items: { label: string; value: ReactNode; tone: MetricTone }[] }) {
  return (
    <ul className={ui.metrics}>
      {items.map((m) => (
        <li key={m.label} className={ui.metric} data-tone={m.tone}>
          <span className={ui.metricLabel}>{m.label}</span>
          <span className={ui.metricValue}>{m.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Switches between the views of one page. */
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className={ui.tabs} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={ui.tab} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export function Badge({ tone, small, children }: { tone: Tone; small?: boolean; children: ReactNode }) {
  return (
    <span className={ui.badge} data-tone={tone} data-size={small ? 'sm' : undefined}>
      {children}
    </span>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
}) {
  return (
    <label className={cx(ui.search, className)}>
      <Icon name="search" />
      <input
        type="search"
        className={ui.searchInput}
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function DateField({
  value,
  onChange,
  label,
  min,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  min?: string;
  className?: string;
}) {
  return (
    <label className={cx(ui.control, className)}>
      <input
        type="date"
        className={ui.dateInput}
        value={value}
        min={min}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
      <Icon name="calendar" />
    </label>
  );
}

export function Field({ label, hint, full, children }: { label: string; hint?: string; full?: boolean; children: ReactNode }) {
  return (
    <label className={cx(ui.field, full && ui.full)}>
      <span className={ui.fieldLabel}>{label}</span>
      {children}
      {hint && <span className={ui.hint}>{hint}</span>}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={ui.empty}>{children}</p>;
}

export { ui, cx };
