import { useEvent } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { ParkedGuard } from '../../src/components/ParkedGuard';
import { SafeWebView } from '../../src/components/SafeWebView';
import { SafetyGate } from '../../src/components/SafetyGate';
import { Screen } from '../../src/components/Screen';
import { Empty } from '../../src/components/StateView';
import { Txt } from '../../src/components/Txt';
import { pickTitle } from '../../src/i18n';
import { useI18n } from '../../src/i18n/use';
import { contentStore } from '../../src/lib/content';
import { licenseStore } from '../../src/lib/license';
import { openExternal } from '../../src/lib/links';
import { play } from '../../src/lib/player';
import { isLocked } from '../../src/lib/sections';
import { useStore } from '../../src/lib/store';
import { SPACE, usePalette } from '../../src/theme';

/** Sections the admin adds without an app update: web page, video/HLS, audio stream, external link. */
export default function GenericSection() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { t, locale } = useI18n();
  const p = usePalette();
  const view = useStore(licenseStore);
  const section = useStore(contentStore).data?.sections.find((s) => s.key === key) ?? null;
  const locked = section ? isLocked(section, view) : false;

  useEffect(() => {
    if (section && locked) router.replace('/expired');
  }, [section, locked]);

  const cfg = section?.config ?? {};
  const url = typeof cfg.url === 'string' && /^https:\/\//i.test(cfg.url) ? cfg.url : null;
  const title = section ? pickTitle(locale, section) : '';

  if (!section || !url || locked) {
    return (
      <Screen title={title}>
        <Empty icon="puzzle-outline" text={t(section ? 'section.unsupported' : 'common.empty')} />
      </Screen>
    );
  }

  switch (section.type) {
    case 'webview': {
      const hosts = Array.isArray(cfg.allowed_hosts) ? (cfg.allowed_hosts as unknown[]).filter((h): h is string => typeof h === 'string') : [];
      return (
        <Screen title={title} scroll={false} bleed>
          <ParkedGuard>
            <SafeWebView url={url} allowedHosts={hosts.length ? hosts : [new URL(url).hostname]} />
          </ParkedGuard>
        </Screen>
      );
    }
    case 'video':
    case 'hls':
      return (
        <Screen title={title}>
          <SafetyGate>
            <ParkedGuard>
              <InlineVideo url={url} />
            </ParkedGuard>
          </SafetyGate>
        </Screen>
      );
    case 'audio':
      return (
        <Screen title={title}>
          <View style={styles.center}>
            <Icon name={section.icon || 'music'} size={72} color={section.color ?? p.accent} />
            <Button
              icon="play"
              label={t('common.play')}
              onPress={() => void play({ kind: 'radio', id: `section-${section.key}`, title, subtitle: null, artwork: section.image_url, urls: [url], live: cfg.live !== false })}
            />
          </View>
        </Screen>
      );
    case 'external_link':
      return (
        <Screen title={title}>
          <View style={styles.center}>
            <Icon name={section.icon || 'open-in-new'} size={72} color={section.color ?? p.accent} />
            <Txt tone="dim" align="center">{new URL(url).hostname}</Txt>
            <Button icon="open-in-new" label={t('common.open_outside')} onPress={() => openExternal(url)} />
          </View>
        </Screen>
      );
    default:
      return (
        <Screen title={title}>
          <Empty icon="puzzle-outline" text={t('section.unsupported')} />
        </Screen>
      );
  }
}

function InlineVideo({ url }: { url: string }) {
  const { t } = useI18n();
  const player = useVideoPlayer({ uri: url }, (pl) => pl.play());
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  return (
    <View style={styles.videoWrap}>
      <View style={styles.video}>
        <VideoView player={player} style={StyleSheet.absoluteFill} surfaceType="textureView" nativeControls allowsPictureInPicture contentFit="contain" />
      </View>
      {status === 'error' ? <Txt tone="danger" align="center">{t('tv.error')}</Txt> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: SPACE.lg, paddingVertical: SPACE.xxl },
  videoWrap: { gap: SPACE.md },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 16, overflow: 'hidden' },
});
