import { useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { YOUTUBE_WEBVIEW_HOSTS, youtubeWebUrl, type YouTubeKind } from '@iq-carplay/shared';
import { FavButton } from '../../src/components/FavButton';
import { SafeWebView } from '../../src/components/SafeWebView';
import { ParkedGuard } from '../../src/components/ParkedGuard';
import { SafetyGate } from '../../src/components/SafetyGate';
import { Screen } from '../../src/components/Screen';
import { Empty } from '../../src/components/StateView';
import { useI18n } from '../../src/i18n/use';
import { contentStore } from '../../src/lib/content';
import { useStore } from '../../src/lib/store';

/** YouTube's own mobile site inside a WebView — no Data API, no stream extraction. */
export default function YouTubeView() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const item = useStore(contentStore).data?.youtube.find((y) => y.id === id);
  if (!item || !item.youtube_id) {
    return (
      <Screen title={t('youtube.title')}>
        <Empty icon="youtube" text={t('common.empty')} />
      </Screen>
    );
  }
  const kind: YouTubeKind = item.kind === 'channel' || item.kind === 'playlist' ? item.kind : 'video';
  return (
    <Screen title={item.title} scroll={false} bleed actions={<FavButton item={{ kind: 'youtube', id: item.id, title: item.title, image: item.thumbnail_url }} />}>
      <SafetyGate>
        <ParkedGuard>
          <SafeWebView url={youtubeWebUrl({ kind, id: item.youtube_id })} allowedHosts={YOUTUBE_WEBVIEW_HOSTS} />
        </ParkedGuard>
      </SafetyGate>
    </Screen>
  );
}
