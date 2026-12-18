import { useLocalSearchParams } from 'expo-router';
import { ParkedGuard } from '../../src/components/ParkedGuard';
import { SafeWebView } from '../../src/components/SafeWebView';
import { Screen } from '../../src/components/Screen';
import { Empty } from '../../src/components/StateView';
import { useI18n } from '../../src/i18n/use';
import { contentStore } from '../../src/lib/content';
import { useStore } from '../../src/lib/store';

export default function WebsiteView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const site = useStore(contentStore).data?.websites.find((w) => w.id === id);
  if (!site?.url) {
    return (
      <Screen title={t('web.title')}>
        <Empty icon="web" text={t('common.empty')} />
      </Screen>
    );
  }
  let hosts = site.allowed_hosts ?? [];
  if (hosts.length === 0) {
    try {
      hosts = [new URL(site.url).hostname];
    } catch {
      hosts = [];
    }
  }
  return (
    <Screen title={site.name} scroll={false} bleed>
      <ParkedGuard>
        <SafeWebView url={site.url} allowedHosts={hosts} />
      </ParkedGuard>
    </Screen>
  );
}
