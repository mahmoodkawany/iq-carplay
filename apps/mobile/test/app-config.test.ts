import { describe, expect, it } from 'vitest';
import appConfig from '../app.config';

describe('app config', () => {
  const android = appConfig({ config: {} } as never).android!;

  it('keeps the music permission in the APK (a blocked permission is stripped from the manifest)', () => {
    expect(android.permissions).toContain('android.permission.READ_MEDIA_AUDIO');
    const blocked = android.blockedPermissions ?? [];
    for (const p of ['android.permission.READ_MEDIA_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.READ_CONTACTS']) {
      expect(blocked).not.toContain(p);
    }
  });
});
