import { useEvent } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Banner } from '../../src/components/Banner';
import { Button } from '../../src/components/Button';
import { FavButton } from '../../src/components/FavButton';
import { ListRow } from '../../src/components/ListRow';
import { ParkedGuard } from '../../src/components/ParkedGuard';
import { SafetyGate } from '../../src/components/SafetyGate';
import { Screen } from '../../src/components/Screen';
import { Empty } from '../../src/components/StateView';
import { Thumb } from '../../src/components/Thumb';
import { Txt } from '../../src/components/Txt';
import { pickName } from '../../src/i18n';
import { useI18n } from '../../src/i18n/use';
import { contentStore } from '../../src/lib/content';
import { licenseStore } from '../../src/lib/license';
import { play as playAudio } from '../../src/lib/player';
import { isLocked } from '../../src/lib/sections';
import { useStore } from '../../src/lib/store';
import type { Channel } from '../../src/lib/types';
import { SPACE } from '../../src/theme';

export default function TvPlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const channel = content.data?.channels.find((c) => c.id === id) ?? null;

  useEffect(() => {
    if (channel && isLocked(channel, view)) router.replace('/expired');
  }, [channel, view]);

  if (!channel || !channel.stream_url) {
    return (
      <Screen title={t('tv.title')}>
        <Empty icon="television-off" text={t('common.empty')} />
      </Screen>
    );
  }

  const name = pickName(locale, channel);
  return (
    <Screen
      title={name}
      actions={<FavButton item={{ kind: 'channel', id: channel.id, title: name, image: channel.logo_url }} />}
    >
      <SafetyGate>
        <ParkedGuard>
          <Player key={channel.id} channel={channel} />
        </ParkedGuard>
        <OtherChannels current={channel.id} />
      </SafetyGate>
    </Screen>
  );
}

// a dead or frozen stream often never reports an error: no picture in this time counts as one
const STALL_MS = 20_000;

function Player({ channel }: { channel: Channel }) {
  useKeepAwake();
  const { t, locale } = useI18n();
  const { width, height } = useWindowDimensions();
  const urls = useMemo(
    () => [channel.stream_url, channel.backup_url].filter((u): u is string => !!u),
    [channel.stream_url, channel.backup_url],
  );
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);

  const player = useVideoPlayer({ uri: urls[0]! }, (pl) => {
    pl.play();
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  const switchOrGiveUp = useCallback(() => {
    if (index === 0 && urls[1]) {
      setIndex(1);
      player.replace({ uri: urls[1] });
      player.play();
    } else {
      setFailed(true);
      player.pause();
    }
  }, [index, urls, player]);

  useEffect(() => {
    if (failed || status === 'readyToPlay') return;
    if (status === 'error') {
      switchOrGiveUp();
      return;
    }
    const timer = setTimeout(switchOrGiveUp, STALL_MS);
    return () => clearTimeout(timer);
  }, [status, failed, switchOrGiveUp]);

  const videoHeight = Math.min(Math.round((width - SPACE.lg * 2) * 9 / 16), Math.round(height * 0.62));

  return (
    <View style={styles.playerWrap}>
      <View style={[styles.video, { height: videoHeight }]}>
        {/* textureView: a SurfaceView draws black inside a scrolling, rounded container on many phones */}
        <VideoView player={player} style={StyleSheet.absoluteFill} surfaceType="textureView" nativeControls allowsPictureInPicture contentFit="contain" />
        {status !== 'readyToPlay' && !failed ? (
          <View style={styles.loading} pointerEvents="none">
            <ActivityIndicator size="large" color="#fff" />
          </View>
        ) : null}
      </View>
      {index === 1 && status !== 'readyToPlay' && !failed ? <Banner icon="swap-horizontal" text={t('tv.trying_backup')} /> : null}
      {failed ? (
        <Banner
          icon="alert-circle"
          tone="danger"
          text={t('tv.error')}
          action={t('tv.retry')}
          onPress={() => {
            setFailed(false);
            setIndex(0);
            player.replace({ uri: urls[0]! });
            player.play();
          }}
        />
      ) : null}
      {channel.audio_url ? (
        <Button
          kind="secondary"
          icon="headphones"
          label={t('tv.audio_only')}
          onPress={() => {
            player.pause();
            void playAudio({
              kind: 'radio',
              id: `tv-${channel.id}`,
              title: pickName(locale, channel),
              subtitle: t('tv.title'),
              artwork: channel.logo_url,
              urls: [channel.audio_url!],
              live: true,
            });
          }}
        />
      ) : null}
    </View>
  );
}

function OtherChannels({ current }: { current: string }) {
  const { t, locale } = useI18n();
  const content = useStore(contentStore);
  const view = useStore(licenseStore);
  const others = (content.data?.channels ?? []).filter((c) => c.id !== current && !isLocked(c, view)).slice(0, 30);
  if (others.length === 0) return null;
  return (
    <View style={styles.list}>
      <Txt v="label" tone="dim">{t('tv.channels')}</Txt>
      {others.map((c) => (
        <ListRow
          key={c.id}
          title={pickName(locale, c)}
          leading={<Thumb uri={c.logo_url} icon="television-classic" size={48} />}
          onPress={() => router.replace(`/tv/${c.id}`)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  playerWrap: { gap: SPACE.md },
  video: { width: '100%', backgroundColor: '#000', borderRadius: 16, overflow: 'hidden' },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  list: { gap: SPACE.sm, marginTop: SPACE.md },
});
