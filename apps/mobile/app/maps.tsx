import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../src/components/Button';
import { Chips } from '../src/components/Chips';
import { Icon } from '../src/components/Icon';
import { ListRow } from '../src/components/ListRow';
import { Screen } from '../src/components/Screen';
import { SearchField } from '../src/components/SearchField';
import { Txt } from '../src/components/Txt';
import { useI18n } from '../src/i18n/use';
import { contentStore } from '../src/lib/content';
import { dial, openMapsApp, openPlace, searchMaps } from '../src/lib/links';
import { useStore } from '../src/lib/store';
import { SPACE, usePalette } from '../src/theme';

/** Navigation is never locked. Places open in the phone's maps app (geo:), no Maps API key. */
export default function MapsScreen() {
  const p = usePalette();
  const { t } = useI18n();
  const places = useStore(contentStore).data?.maps ?? [];
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const cats = useMemo(() => [...new Set(places.map((x) => x.category))], [places]);
  const list = places.filter(
    (x) => (cat === 'all' || x.category === cat) && (!query.trim() || `${x.name} ${x.address ?? ''} ${x.governorate ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())),
  );

  return (
    <Screen title={t('maps.title')}>
      <Button icon="map-search" label={t('maps.open')} onPress={openMapsApp} />
      <SearchField value={query} onChange={setQuery} placeholder={t('maps.search')} onSubmit={() => query.trim() && searchMaps(query)} icon="map-marker-radius" />
      {query.trim() ? <Button kind="secondary" icon="navigation-variant" label={`${t('maps.go')}: ${query.trim()}`} onPress={() => searchMaps(query)} /> : null}

      {places.length > 0 ? (
        <>
          <Txt v="label" tone="dim">{t('maps.places')}</Txt>
          {cats.length > 1 ? <Chips value={cat} onChange={setCat} items={[{ id: 'all', label: t('common.all') }, ...cats.map((c) => ({ id: c, label: c }))]} /> : null}
          <View style={styles.list}>
            {list.map((x) => (
              <ListRow
                key={x.id}
                title={x.name}
                subtitle={[x.address, x.governorate].filter(Boolean).join('  ')}
                leading={<Icon name="map-marker" size={30} color="#34A853" />}
                trailing={
                  x.phone ? (
                    <Button compact kind="secondary" icon="phone" label={t('common.call')} onPress={() => dial(x.phone!)} />
                  ) : (
                    <Icon name="navigation-variant" size={28} color={p.accent} />
                  )
                }
                onPress={() => openPlace(x.latitude, x.longitude, x.name)}
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: SPACE.sm } });
