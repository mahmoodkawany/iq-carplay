import { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, TextInput, View } from 'react-native';
import { Banner } from '../src/components/Banner';
import { Button } from '../src/components/Button';
import { Chips } from '../src/components/Chips';
import { DateSheet } from '../src/components/DateSheet';
import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { Txt } from '../src/components/Txt';
import { formatDate, formatDays, type StringKey } from '../src/i18n';
import { useI18n } from '../src/i18n/use';
import {
  addReading,
  currentKm,
  expiryState,
  kmPerDay,
  latestReading,
  OIL_KM_CHOICES,
  OIL_MONTH_CHOICES,
  oilState,
  parseKm,
  recordOilChange,
  ymdOf,
  ymdStart,
  type CarBook,
  type Ymd,
} from '../src/lib/carbook';
import { carbookStore, rescheduleCarbook, saveCarbook } from '../src/lib/carbookStore';
import { askNotificationPermission, notificationsAllowed } from '../src/lib/notify';
import { useStore } from '../src/lib/store';
import { FONT, RADIUS, SPACE, tint, usePalette } from '../src/theme';

/** 45000 → "45,000" (no Intl dependency). */
function km(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const MONTH_LABEL: Record<number, StringKey> = { 3: 'carbook.m3', 6: 'carbook.m6', 12: 'carbook.m12' };

/** Car logbook: odometer, oil change, insurance and annual registration, with reminders. */
export default function CarbookScreen() {
  const { t } = useI18n();
  const book = useStore(carbookStore);
  const [alerts, setAlerts] = useState<boolean | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') void notificationsAllowed().then(setAlerts);
  }, []);

  return (
    <Screen title={t('carbook.title')}>
      <Txt tone="dim">{t('carbook.intro')}</Txt>
      {alerts === false ? (
        <Banner
          icon="bell-off"
          tone="warn"
          text={t('carbook.notify_off')}
          action={t('carbook.notify_on')}
          onPress={async () => {
            const ok = await askNotificationPermission();
            setAlerts(ok);
            if (ok) void rescheduleCarbook();
          }}
        />
      ) : null}
      <OdometerCard book={book} />
      <OilCard book={book} />
      <ExpiryCard book={book} kind="insurance" />
      <ExpiryCard book={book} kind="annual" />
      <Txt v="caption" tone="faint" align="center">{t('carbook.reminders_note')}</Txt>
      <Txt v="caption" tone="faint" align="center">{t('carbook.private')}</Txt>
    </Screen>
  );
}

// ---------------------------------------------------------------- building blocks

function Card({ icon, title, color, status, children }: { icon: string; title: string; color: string; status?: Status | null; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.line }]}>
      <View style={styles.cardHead}>
        <View style={[styles.cardIcon, { backgroundColor: tint(color, 0.16) }]}>
          <Icon name={icon} size={26} color={color} />
        </View>
        <Txt v="heading" style={styles.flex}>{title}</Txt>
        {status ? <Pill status={status} /> : null}
      </View>
      {children}
    </View>
  );
}

type Status = 'ok' | 'soon' | 'due' | 'expired';

function Pill({ status }: { status: Status }) {
  const p = usePalette();
  const { t } = useI18n();
  const color = status === 'ok' ? p.lamp.active : status === 'soon' ? p.lamp.expired : p.lamp.revoked;
  const label: StringKey = ({ ok: 'carbook.status_ok', soon: 'carbook.status_soon', due: 'carbook.status_due', expired: 'carbook.status_expired' } as const)[status];
  return (
    <View style={[styles.pill, { backgroundColor: tint(color, 0.16), borderColor: tint(color, 0.5) }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Txt v="caption" weight="bold" color={color}>{t(label)}</Txt>
    </View>
  );
}

/** Numeric kilometres field with its own save button and error line. */
function KmField({ placeholder, initial, onSave, onCancel }: { placeholder: string; initial?: number | null; onSave: (km: number) => void; onCancel: () => void }) {
  const p = usePalette();
  const { t, rtl } = useI18n();
  const [text, setText] = useState(initial != null ? String(initial) : '');
  const [error, setError] = useState(false);
  const submit = () => {
    const value = parseKm(text);
    if (value === null) {
      setError(true);
      return;
    }
    onSave(value);
  };
  return (
    <View style={styles.gap}>
      <TextInput
        value={text}
        onChangeText={(v) => {
          setText(v);
          setError(false);
        }}
        placeholder={placeholder}
        placeholderTextColor={p.faint}
        keyboardType="number-pad"
        returnKeyType="done"
        onSubmitEditing={submit}
        autoFocus
        accessibilityLabel={placeholder}
        style={[styles.input, { color: p.text, borderColor: error ? p.danger : p.line, backgroundColor: p.raised, textAlign: rtl ? 'right' : 'left' }]}
      />
      {error ? <Txt v="caption" tone="danger">{t('carbook.odo_invalid')}</Txt> : null}
      <View style={styles.actions}>
        <Button label={t('carbook.save')} icon="check" onPress={submit} style={styles.flex} />
        <Button kind="secondary" label={t('common.cancel')} onPress={onCancel} style={styles.flex} />
      </View>
    </View>
  );
}

/** Saves a reading; a value below the last one asks before restarting the history. */
function saveReading(book: CarBook, value: number, labels: { title: string; body: string; fix: string; cancel: string }, done: () => void) {
  const r = addReading(book, value, Date.now());
  if (r.ok) {
    saveCarbook(r.book);
    done();
    return;
  }
  if (r.reason !== 'lower') return;
  Alert.alert(labels.title, labels.body, [
    { text: labels.cancel, style: 'cancel' },
    {
      text: labels.fix,
      onPress: () => {
        const fixed = addReading(book, value, Date.now(), true);
        if (fixed.ok) {
          saveCarbook(fixed.book);
          done();
        }
      },
    },
  ]);
}

function yearsAround(): number[] {
  const y = new Date().getFullYear();
  return [y - 1, y, y + 1, y + 2, y + 3];
}

// ---------------------------------------------------------------- cards

function OdometerCard({ book }: { book: CarBook }) {
  const p = usePalette();
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const cur = currentKm(book);
  const last = latestReading(book);
  const pace = kmPerDay(book);

  return (
    <Card icon="counter" title={t('carbook.odo')} color={p.accent}>
      {cur !== null ? (
        <>
          <Txt v="display" align="center" style={styles.big}>{t('carbook.km', { km: km(cur) })}</Txt>
          {last ? <Txt v="caption" tone="dim" align="center">{t('carbook.odo_updated', { date: formatDate(locale, last.at) })}</Txt> : null}
          {pace ? <Txt v="caption" tone="dim" align="center">{t('carbook.pace', { km: km(pace) })}</Txt> : null}
        </>
      ) : (
        <Txt tone="dim">{t('carbook.odo_none')}</Txt>
      )}
      {editing ? (
        <KmField
          placeholder={t('carbook.odo_placeholder')}
          onCancel={() => setEditing(false)}
          onSave={(value) =>
            saveReading(
              book,
              value,
              {
                title: t('carbook.odo_lower_title'),
                body: t('carbook.odo_lower_body', { km: km(last?.km ?? 0) }),
                fix: t('carbook.odo_lower_fix'),
                cancel: t('common.cancel'),
              },
              () => setEditing(false),
            )
          }
        />
      ) : (
        <Button icon="pencil" label={t('carbook.odo_update')} onPress={() => setEditing(true)} />
      )}
    </Card>
  );
}

function OilCard({ book }: { book: CarBook }) {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<'none' | 'done' | 'edit'>('none');
  const [editDate, setEditDate] = useState<Ymd | null>(null);
  const [picking, setPicking] = useState(false);
  const s = oilState(book, Date.now());
  const status: Status | null = s.level === 'unset' ? null : s.level;

  return (
    <Card icon="oil" title={t('carbook.oil')} color="#E2A400" status={status}>
      {s.level === 'unset' ? (
        <Txt tone="dim">{t('carbook.oil_unset')}</Txt>
      ) : (
        <View style={styles.gapSm}>
          <Txt v="heading">{t('carbook.oil_next', { km: km(s.nextKm!) })}</Txt>
          <Txt weight="bold" tone={s.remainingKm! <= 0 ? 'danger' : 'text'}>
            {s.remainingKm! > 0 ? t('carbook.oil_left', { km: km(s.remainingKm!) }) : t('carbook.oil_over', { km: km(-s.remainingKm!) })}
          </Txt>
          {s.dueAt !== null && s.level !== 'due' ? <Txt tone="dim">{t('carbook.oil_date', { date: formatDate(locale, s.dueAt) })}</Txt> : null}
          <Txt v="caption" tone="faint">{t('carbook.oil_last', { km: km(book.oil.lastKm!), date: formatDate(locale, book.oil.lastAt!) })}</Txt>
        </View>
      )}

      <Txt v="label" tone="dim">{t('carbook.oil_every_km')}</Txt>
      <Chips
        value={String(book.oil.everyKm)}
        onChange={(id) => saveCarbook({ ...book, oil: { ...book.oil, everyKm: Number(id) } })}
        items={OIL_KM_CHOICES.map((n) => ({ id: String(n), label: t('carbook.km', { km: km(n) }) }))}
      />
      <Txt v="label" tone="dim">{t('carbook.oil_every_months')}</Txt>
      <Chips
        value={String(book.oil.everyMonths)}
        onChange={(id) => saveCarbook({ ...book, oil: { ...book.oil, everyMonths: Number(id) } })}
        items={OIL_MONTH_CHOICES.map((n) => ({ id: String(n), label: t(MONTH_LABEL[n]!) }))}
      />

      {mode === 'done' ? (
        <View style={styles.gapSm}>
          <Txt v="label">{t('carbook.oil_done_hint')}</Txt>
          <KmField
            placeholder={t('carbook.odo_placeholder')}
            initial={currentKm(book)}
            onCancel={() => setMode('none')}
            onSave={(value) => {
              const r = recordOilChange(book, value, Date.now());
              if (r.ok) saveCarbook(r.book);
              setMode('none');
            }}
          />
        </View>
      ) : mode === 'edit' ? (
        <View style={styles.gapSm}>
          <Txt v="label">{t('carbook.oil_edit_date')}</Txt>
          <Button
            kind="secondary"
            icon="calendar"
            label={editDate ? formatDate(locale, ymdStart(editDate)) : t('carbook.oil_edit_date')}
            onPress={() => setPicking(true)}
          />
          <Txt v="label">{t('carbook.oil_edit_km')}</Txt>
          <KmField
            placeholder={t('carbook.odo_placeholder')}
            initial={book.oil.lastKm}
            onCancel={() => setMode('none')}
            onSave={(value) => {
              const at = editDate ? ymdStart(editDate) + 12 * 3_600_000 : book.oil.lastAt ?? Date.now();
              saveCarbook({ ...book, oil: { ...book.oil, lastKm: value, lastAt: Math.min(at, Date.now()) } });
              setMode('none');
            }}
          />
          <DateSheet
            visible={picking}
            value={editDate}
            title={t('carbook.oil_edit_date')}
            years={yearsAround().slice(0, 2)}
            onClose={() => setPicking(false)}
            onDone={(ymd) => {
              setEditDate(ymd);
              setPicking(false);
            }}
          />
        </View>
      ) : (
        <View style={styles.gapSm}>
          <Button icon="oil" label={t('carbook.oil_done')} onPress={() => setMode('done')} />
          <Button
            kind="secondary"
            icon="pencil"
            label={t('carbook.oil_edit')}
            onPress={() => {
              setEditDate(book.oil.lastAt ? ymdOf(book.oil.lastAt) : null);
              setMode('edit');
            }}
          />
        </View>
      )}
    </Card>
  );
}

function ExpiryCard({ book, kind }: { book: CarBook; kind: 'insurance' | 'annual' }) {
  const { t, locale } = useI18n();
  const [picking, setPicking] = useState(false);
  const ymd = book[kind];
  const s = expiryState(ymd, Date.now());
  const status: Status | null = s.level === 'unset' ? null : s.level === 'today' ? 'due' : s.level;
  const title = kind === 'insurance' ? t('carbook.insurance') : t('carbook.annual');

  return (
    <Card icon={kind === 'insurance' ? 'shield-car' : 'card-account-details-outline'} title={title} color={kind === 'insurance' ? '#2F80ED' : '#9B51E0'} status={status}>
      {ymd && s.days !== null ? (
        <View style={styles.gapSm}>
          <Txt v="heading">{t('carbook.ends', { date: formatDate(locale, ymdStart(ymd)) })}</Txt>
          <Txt weight="bold" tone={s.days <= 0 ? 'danger' : 'text'}>
            {s.days > 0
              ? t('carbook.left_days', { days: formatDays(locale, s.days) })
              : s.days === 0
                ? t('carbook.ends_today')
                : t('carbook.expired_days', { days: formatDays(locale, -s.days) })}
          </Txt>
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button
          icon="calendar"
          kind={ymd ? 'secondary' : 'primary'}
          label={ymd ? t('carbook.change_date') : t('carbook.set_date')}
          onPress={() => setPicking(true)}
          style={styles.flex}
        />
        {ymd ? <Button kind="ghost" icon="delete-outline" label={t('carbook.clear')} onPress={() => saveCarbook({ ...book, [kind]: null })} /> : null}
      </View>
      <DateSheet
        visible={picking}
        value={ymd}
        title={title}
        years={yearsAround()}
        onClose={() => setPicking(false)}
        onDone={(picked) => {
          saveCarbook({ ...book, [kind]: picked });
          setPicking(false);
        }}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACE.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  cardIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: SPACE.md, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  big: { fontSize: 40, lineHeight: 54 },
  input: { minHeight: 56, borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: SPACE.lg, fontSize: 20, fontFamily: FONT.medium },
  actions: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'center' },
  gap: { gap: SPACE.sm },
  gapSm: { gap: SPACE.xs },
  flex: { flex: 1 },
});
