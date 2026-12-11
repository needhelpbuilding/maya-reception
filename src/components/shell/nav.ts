import type { IconName } from '@/components/ui/Icon';

export const NAV: { label: string; href: string; icon: string }[] = [
  { label: 'Overview', href: '/overview', icon: 'grid' },
  { label: 'Appointments', href: '/appointments', icon: 'calendar' },
  { label: 'Doctors', href: '/doctors', icon: 'doctor' },
  { label: 'Patients', href: '/patients', icon: 'users' },
  { label: 'Admissions', href: '/admissions', icon: 'bed' },
  { label: 'Billing', href: '/payments', icon: 'receipt' },
  { label: 'Inquiries', href: '/inquiries', icon: 'help' },
  { label: 'Support', href: '/support', icon: 'headset' },
  { label: 'WhatsApp', href: '/notifications', icon: 'bell' },
];

export const navIcon = (icon: string, active: boolean) => `nav-${icon}${active ? '-active' : ''}` as IconName;

export const EMERGENCY_PHONE = process.env.NEXT_PUBLIC_HOSPITAL_PHONE?.replace(/^\+91\s*/, '') || '9839752108';
