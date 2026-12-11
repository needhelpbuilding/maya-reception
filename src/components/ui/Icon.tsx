/* Icons exported from the Figma reception screens (public/reception). Each
   file carries its own colour, so state changes swap files, not CSS. */

export type IconName =
  | 'action-cancel'
  | 'action-check'
  | 'action-refresh'
  | 'action-send'
  | 'alert'
  | 'arrow'
  | 'calendar'
  | 'chevron'
  | 'chevron-small'
  | 'doctor'
  | 'down'
  | 'nav-bed'
  | 'nav-bed-active'
  | 'nav-bell'
  | 'nav-bell-active'
  | 'nav-calendar'
  | 'nav-calendar-active'
  | 'nav-doctor'
  | 'nav-doctor-active'
  | 'nav-grid'
  | 'nav-grid-active'
  | 'nav-headset'
  | 'nav-headset-active'
  | 'nav-help'
  | 'nav-help-active'
  | 'nav-logout'
  | 'nav-phone'
  | 'nav-receipt'
  | 'nav-receipt-active'
  | 'nav-users'
  | 'nav-users-active'
  | 'phone'
  | 'plus'
  | 'print'
  | 'search'
  | 'search-toolbar'
  | 'send-white'
  | 'user'
  | 'userplus';

const SIZES: Partial<Record<IconName, number>> = {
  alert: 24,
  arrow: 20,
  chevron: 16,
  'chevron-small': 14,
  phone: 16,
  search: 20,
};

export default function Icon({ name, size, className }: { name: IconName; size?: number; className?: string }) {
  const s = size ?? SIZES[name] ?? (name.startsWith('nav-') && name !== 'nav-phone' ? 20 : 18);
  return (
    // Static SVGs: next/image adds nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/reception/${name}.svg`} width={s} height={s} alt="" aria-hidden="true" className={className} style={{ flex: 'none', display: 'block' }} />
  );
}
