import { Contact, ContactField, ContactsSortOrder, getPermissionsAsync, requestPermissionsAsync } from 'expo-contacts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Button } from '../src/components/Button';
import { Icon } from '../src/components/Icon';
import { ListRow, SectionTitle } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { SearchField } from '../src/components/SearchField';
import { Loading } from '../src/components/StateView';
import { Txt } from '../src/components/Txt';
import { pickName } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import { contentStore } from '../src/lib/content';
import { dial, openDialer } from '../src/lib/links';
import { useStore } from '../src/lib/store';
import { RADIUS, SPACE, tint, usePalette } from '../src/theme';

interface LocalContact {
  id: string;
  name: string;
  numbers: string[];
}

type Perm = 'unknown' | 'granted' | 'denied' | 'ask';

/**
 * Phone contacts are read on the phone and shown here only — never sent to the server.
 * Emergency and service numbers come from the admin panel and are never locked.
 */
export default function ContactsScreen() {
  const p = usePalette();
  const { t, locale } = useI18n();
  const services = useStore(contentStore).data?.service_contacts ?? [];
  const [perm, setPerm] = useState<Perm>('unknown');
  const [contacts, setContacts] = useState<LocalContact[] | null>(null);
  const [query, setQuery] = useState('');

  const loadContacts = useCallback(async () => {
    try {
      const rows = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.PHONES] as const, { sortOrder: ContactsSortOrder.GivenName });
      setContacts(
        rows
          .map((r) => ({
            id: r.id,
            name: (r.fullName ?? '').trim(),
            numbers: [...new Set((r.phones ?? []).map((ph) => ph.number ?? '').filter(Boolean))],
          }))
          .filter((c) => c.numbers.length > 0)
          .map((c) => ({ ...c, name: c.name || c.numbers[0]! })),
      );
    } catch {
      setContacts([]);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      setPerm('denied');
      return;
    }
    void (async () => {
      const r = await getPermissionsAsync();
      if (r.granted) {
        setPerm('granted');
        await loadContacts();
      } else setPerm(r.canAskAgain ? 'ask' : 'denied');
    })();
  }, [loadContacts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    if (!contacts) return [];
    if (!q) return contacts.slice(0, 400);
    return contacts.filter((c) => c.name.toLowerCase().includes(q) || (digits.length >= 3 && c.numbers.some((n) => n.replace(/\D/g, '').includes(digits)))).slice(0, 200);
  }, [contacts, query]);

  const emergency = services.filter((s) => s.is_emergency);
  const other = services.filter((s) => !s.is_emergency);

  return (
    <Screen title={t('contacts.title')} actions={<Button compact kind="secondary" icon="dialpad" label={t('contacts.dialer')} onPress={openDialer} />}>
      {services.length > 0 ? (
        <>
          <SectionTitle>{t('contacts.services')}</SectionTitle>
          <View style={styles.grid}>
            {emergency.map((s) => (
              <ServiceButton key={s.id} name={pickName(locale, s)} phone={s.phone} emergency />
            ))}
          </View>
          {other.length > 0 ? (
            <View style={styles.list}>
              {other.map((s) => (
                <ListRow
                  key={s.id}
                  title={pickName(locale, s)}
                  subtitle={[s.phone, s.governorate].filter(Boolean).join('  ')}
                  leading={<Icon name="phone-in-talk" size={26} color={p.glow} />}
                  onPress={() => dial(s.phone)}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : null}

      <SectionTitle>{t('contacts.mine')}</SectionTitle>
      {perm === 'unknown' ? (
        <Loading />
      ) : perm !== 'granted' ? (
        <View style={[styles.permission, { backgroundColor: p.surface, borderColor: p.line }]}>
          <Icon name="shield-account" size={36} color={p.glow} />
          <Txt tone="dim">{perm === 'denied' && Platform.OS !== 'web' ? t('contacts.denied') : t('contacts.permission')}</Txt>
          {perm === 'ask' ? (
            <Button
              icon="account-multiple-check"
              label={t('contacts.allow')}
              onPress={async () => {
                const r = await requestPermissionsAsync();
                if (r.granted) {
                  setPerm('granted');
                  await loadContacts();
                } else setPerm(r.canAskAgain ? 'ask' : 'denied');
              }}
            />
          ) : null}
        </View>
      ) : (
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t('contacts.search')} />
          {contacts === null ? (
            <Loading />
          ) : filtered.length === 0 ? (
            <Txt tone="dim" align="center">{t('contacts.none')}</Txt>
          ) : (
            <View style={styles.list}>
              {filtered.map((c) => (
                <ListRow
                  key={c.id}
                  title={c.name}
                  subtitle={c.numbers.join('  ')}
                  leading={<Initial name={c.name} />}
                  trailing={<Icon name="phone" size={26} color={p.lamp.active} />}
                  onPress={() => dial(c.numbers[0]!)}
                />
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

function ServiceButton({ name, phone, emergency }: { name: string; phone: string; emergency?: boolean }) {
  const p = usePalette();
  const color = emergency ? p.lamp.revoked : p.glow;
  return (
    <View style={styles.cell}>
      <Button kind="secondary" icon="phone-alert" label={`${name}  ${phone}`} onPress={() => dial(phone)} style={{ borderColor: tint(color, 0.6), backgroundColor: tint(color, 0.12) }} />
    </View>
  );
}

function Initial({ name }: { name: string }) {
  const p = usePalette();
  return (
    <View style={[styles.initial, { backgroundColor: tint(p.accent, 0.16) }]}>
      <Txt v="heading" tone="accent" align="center">{[...name][0]?.toUpperCase() ?? '#'}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACE.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  cell: { flexGrow: 1, flexBasis: 220 },
  permission: { gap: SPACE.md, padding: SPACE.lg, borderRadius: RADIUS.md, borderWidth: 1 },
  initial: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
