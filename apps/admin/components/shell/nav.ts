export interface NavItem {
  href: string;
  label: string;
  icon: string;
  permission: string | null; // null = any active admin
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sidebar from the project brief, §20 — grouped by job. */
export const NAV: NavGroup[] = [
  {
    label: 'نظرة عامة',
    items: [{ href: '/admin', label: 'لوحة المعلومات', icon: 'gauge', permission: 'dashboard.read' }],
  },
  {
    label: 'المشتركون والاشتراكات',
    items: [
      { href: '/admin/subscribers', label: 'المشتركين', icon: 'users', permission: 'subscribers.read' },
      { href: '/admin/codes', label: 'أكواد التفعيل', icon: 'key-round', permission: 'codes.read' },
      { href: '/admin/subscriptions', label: 'الاشتراكات', icon: 'calendar-clock', permission: 'subscriptions.read' },
      { href: '/admin/plans', label: 'الخطط والأسعار', icon: 'tags', permission: null },
      { href: '/admin/devices', label: 'إدارة الأجهزة', icon: 'smartphone', permission: 'devices.read' },
      { href: '/admin/renewals', label: 'التجديدات', icon: 'refresh-cw', permission: 'subscriptions.read' },
      { href: '/admin/finance', label: 'التقارير المالية', icon: 'wallet', permission: 'payments.read' },
    ],
  },
  {
    label: 'المحتوى',
    items: [
      { href: '/admin/sections', label: 'إدارة الأقسام', icon: 'layout-grid', permission: 'content.read' },
      { href: '/admin/channels', label: 'القنوات التلفزيونية', icon: 'tv', permission: 'content.read' },
      { href: '/admin/youtube', label: 'YouTube', icon: 'youtube', permission: 'content.read' },
      { href: '/admin/websites', label: 'المواقع الإلكترونية', icon: 'globe', permission: 'content.read' },
      { href: '/admin/quran', label: 'القرآن الكريم', icon: 'book-open', permission: 'content.read' },
      { href: '/admin/reciters', label: 'القراء والتلاوات', icon: 'mic', permission: 'content.read' },
      { href: '/admin/radio', label: 'الراديو', icon: 'radio', permission: 'content.read' },
      { href: '/admin/maps', label: 'الخرائط', icon: 'map-pin', permission: 'content.read' },
      { href: '/admin/service-contacts', label: 'أرقام الخدمات', icon: 'phone', permission: 'content.read' },
    ],
  },
  {
    label: 'التواصل',
    items: [
      { href: '/admin/notifications', label: 'الإشعارات', icon: 'bell', permission: 'notifications.read' },
      { href: '/admin/support', label: 'إعدادات الدعم وWhatsApp', icon: 'message-circle', permission: 'settings.read' },
    ],
  },
  {
    label: 'النظام',
    items: [
      { href: '/admin/api', label: 'إدارة API', icon: 'plug', permission: 'api.read' },
      { href: '/admin/roles', label: 'الأدوار والصلاحيات', icon: 'shield', permission: 'roles.manage' },
      { href: '/admin/app-versions', label: 'تحديثات التطبيق', icon: 'download', permission: 'settings.read' },
      { href: '/admin/audit', label: 'سجل النشاط', icon: 'scroll-text', permission: 'audit.read' },
      { href: '/admin/settings', label: 'إعدادات النظام', icon: 'settings', permission: 'settings.read' },
    ],
  },
];
