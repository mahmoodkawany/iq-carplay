import { StyleSheet, View } from 'react-native';
import { FavButton } from '../../src/components/FavButton';
import { ListRow } from '../../src/components/ListRow';
import { Screen } from '../../src/components/Screen';
import { Empty, errorText, Failure, Loading } from '../../src/components/StateView';
import { Thumb } from '../../src/components/Thumb';
import { useI18n } from '../../src/i18n/use';
import { contentStore, refreshContent } from '../../src/lib/content';
import { licenseStore } from '../../src/lib/license';
import { openWebsite } from '../../src/lib/open';
import { isLocked } from '../../src/lib/sections';
import { useStore } from '../../src/lib/store';
import { SPACE } from '../../src/theme';

export default function WebsitesList() {
  const { t } = useI18n();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const sites = content.data?.websites ?? [];
  return (
    <Screen title={t('web.title')} refreshing={content.loading} onRefresh={() => void refreshContent()}>
      {!content.data ? (
        content.loading ? <Loading /> : <Failure message={errorText(content.error, t)} onRetry={() => void refreshContent()} />
      ) : sites.length === 0 ? (
        <Empty icon="web" text={t('common.empty')} />
      ) : (
        <View style={styles.list}>
          {sites.map((w) => {
            const locked = isLocked(w, view);
            return (
              <ListRow
                key={w.id}
                title={w.name}
                subtitle={w.description}
                locked={locked}
                leading={<Thumb uri={w.logo_url} icon="web" size={56} />}
                trailing={locked ? null : <FavButton item={{ kind: 'website', id: w.id, title: w.name, image: w.logo_url }} />}
                onPress={() => openWebsite(w, locked)}
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: SPACE.sm } });
