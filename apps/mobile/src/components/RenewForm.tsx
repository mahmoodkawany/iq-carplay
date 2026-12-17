import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/use';
import { ApiError } from '../lib/api';
import { refreshOnline } from '../lib/boot';
import { renew } from '../lib/license';
import { SPACE } from '../theme';
import { Button } from './Button';
import { CodeInput, codeComplete } from './CodeInput';
import { errorText } from './StateView';
import { Txt } from './Txt';

/** Renewal code on an activated phone: keeps the same licence and extends it on the server. */
export function RenewForm({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (!codeComplete(code)) {
      setError(t('activate.code_incomplete'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await renew(code);
      setCode('');
      setDone(true);
      void refreshOnline(true);
      onDone?.();
    } catch (e) {
      if (e instanceof ApiError && !e.offline) setError(e.message);
      else setError(errorText(e instanceof ApiError ? e.code : null, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.box}>
      <CodeInput value={code} onChange={(v) => { setCode(v); setError(null); setDone(false); }} onSubmit={submit} label={t('subscription.renew_code')} invalid={!!error} />
      {error ? <Txt v="label" tone="danger" accessibilityLiveRegion="assertive">{error}</Txt> : null}
      {done ? <Txt v="label" tone="accent" accessibilityLiveRegion="polite">{t('expired.renewed')}</Txt> : null}
      <Button label={t('expired.renew')} icon="refresh" busy={busy} onPress={submit} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.md },
});
