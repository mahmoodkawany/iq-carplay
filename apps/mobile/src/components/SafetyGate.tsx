import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { RADIUS, SPACE, tint, usePalette } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Txt } from './Txt';

/**
 * Video is for passengers or a parked car. The app asks once per launch; it does not
 * try to detect or work around Android's own driver-distraction rules (Android Auto
 * never shows video).
 */
let acknowledged = false;

export function SafetyGate({ children }: { children: ReactNode }) {
  const p = usePalette();
  const { t } = useI18n();
  const [ok, setOk] = useState(acknowledged);
  if (ok) return <>{children}</>;
  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: p.surface, borderColor: tint(p.lamp.expired, 0.5) }]}>
        <Icon name="steering" size={52} color={p.lamp.expired} />
        <Txt v="title" align="center">{t('safety.title')}</Txt>
        <Txt tone="dim" align="center">{t('safety.body')}</Txt>
        <Button
          label={t('safety.confirm')}
          icon="account-check"
          onPress={() => {
            acknowledged = true;
            setOk(true);
          }}
          style={styles.btn}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACE.lg },
  card: { maxWidth: 520, width: '100%', alignItems: 'center', gap: SPACE.md, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1 },
  btn: { alignSelf: 'stretch', marginTop: SPACE.sm },
});
