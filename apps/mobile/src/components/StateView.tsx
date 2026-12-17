import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { SPACE, usePalette } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Txt } from './Txt';

export function errorText(code: string | null | undefined, t: ReturnType<typeof useI18n>['t']): string {
  if (code === 'network') return t('error.network');
  if (code === 'timeout') return t('error.timeout');
  return t('error.generic');
}

export function Loading({ label }: { label?: string }) {
  const p = usePalette();
  const { t } = useI18n();
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={p.accent} />
      <Txt tone="dim" align="center">{label ?? t('common.loading')}</Txt>
    </View>
  );
}

export function Empty({ icon = 'tray', text }: { icon?: string; text: string }) {
  const p = usePalette();
  return (
    <View style={styles.box}>
      <Icon name={icon} size={44} color={p.faint} />
      <Txt tone="dim" align="center">{text}</Txt>
    </View>
  );
}

export function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const p = usePalette();
  const { t } = useI18n();
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Icon name="wifi-strength-off-outline" size={44} color={p.faint} />
      <Txt tone="dim" align="center">{message}</Txt>
      {onRetry ? <Button label={t('common.retry')} icon="refresh" kind="secondary" compact onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', gap: SPACE.md, paddingVertical: SPACE.xxl, paddingHorizontal: SPACE.xl },
});
