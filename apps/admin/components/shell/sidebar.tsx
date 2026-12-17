'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  Bell, BookOpen, CalendarClock, Download, Gauge, Globe, KeyRound, LayoutGrid, MapPin, Menu,
  MessageCircle, Mic, Phone, Plug, Radio, RefreshCw, ScrollText, Settings, Shield, Smartphone,
  Tags, Tv, Users, Wallet, X, SquarePlay, type LucideIcon,
} from 'lucide-react';
import { BRAND } from '@iq-carplay/shared';
import { cn } from '@/components/ui/primitives';
import type { NavGroup } from './nav';

const ICONS: Record<string, LucideIcon> = {
  gauge: Gauge, users: Users, 'key-round': KeyRound, 'calendar-clock': CalendarClock, tags: Tags,
  smartphone: Smartphone, 'refresh-cw': RefreshCw, wallet: Wallet, 'layout-grid': LayoutGrid, tv: Tv,
  youtube: SquarePlay, globe: Globe, 'book-open': BookOpen, mic: Mic, radio: Radio, 'map-pin': MapPin,
  phone: Phone, bell: Bell, 'message-circle': MessageCircle, plug: Plug, shield: Shield,
  download: Download, 'scroll-text': ScrollText, settings: Settings,
};

export function Sidebar({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href));

  const nav = (
    <nav className="flex flex-col gap-5 px-3 pb-6" aria-label="القائمة الرئيسية">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-3 pb-1.5 text-xs text-faint">{g.label}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const Icon = ICONS[item.icon] ?? Gauge;
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm transition-colors',
                      active ? 'bg-panel-2 text-ink' : 'text-mute hover:bg-panel-2/60 hover:text-ink',
                    )}
                  >
                    {active ? <span className="absolute inset-y-1.5 start-0 w-0.5 rounded-full brand-gradient" /> : null}
                    <Icon className={cn('size-4 shrink-0', active ? 'text-cyan' : '')} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const brand = (
    <Link href="/admin" className="flex items-center gap-3 px-6 py-5">
      <span className="grid size-9 place-items-center rounded-lg brand-gradient text-sm font-bold text-white">IQ</span>
      <span className="leading-tight">
        <span className="block font-semibold">{BRAND.name}</span>
        <span className="block text-xs text-mute">لوحة التحكم</span>
      </span>
    </Link>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto border-e border-line bg-panel lg:block">
        {brand}
        {nav}
      </aside>

      <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-2 lg:hidden">
        <Link href="/admin" className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg brand-gradient text-xs font-bold text-white">IQ</span>
          <span className="font-semibold">{BRAND.name}</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md p-2 text-mute hover:bg-panel-2 hover:text-ink"
          aria-label="فتح القائمة"
        >
          <Menu className="size-5" />
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 overflow-y-auto border-e border-line bg-panel">
            <div className="flex items-center justify-between pe-3">
              {brand}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-2 text-mute hover:bg-panel-2"
                aria-label="إغلاق القائمة"
              >
                <X className="size-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      ) : null}
    </>
  );
}
