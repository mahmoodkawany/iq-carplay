'use client';

import { Ban } from 'lucide-react';
import { setDeviceBlocked } from '@/lib/actions/licensing';
import { Button } from '@/components/ui/primitives';
import { ActionDialog } from '@/components/admin/action-dialog';

export function BlockDeviceButton({ id, blocked }: { id: string; blocked: boolean }) {
  return (
    <ActionDialog
      trigger={<Button size="sm" variant="ghost"><Ban /> {blocked ? 'إلغاء الحظر' : 'حظر'}</Button>}
      title={blocked ? 'إلغاء حظر الجهاز' : 'حظر الجهاز'}
      description={blocked ? undefined : 'يُمنع الجهاز من التفعيل بأي كود وتنتهي جلساته الحالية فوراً.'}
      confirmLabel={blocked ? 'إلغاء الحظر' : 'حظر الجهاز'}
      danger={!blocked}
      reasonLabel="السبب"
      run={(reason) => setDeviceBlocked({ device_id: id, blocked: !blocked, reason, path: '/admin/devices' })}
    />
  );
}
