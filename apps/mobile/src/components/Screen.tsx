import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n/use';
import { playerStore } from '../lib/player';
import { useStore } from '../lib/store';
import { RADIUS, SPACE, usePalette } from '../theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export const MINI_PLAYER_HEIGHT = 72;

export interface ScreenProps {
  title?: string;
  /** shows a back button (default true when a title is given) */
  back?: boolean;
  actions?: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** full-bleed content (video, web) */
  bleed?: boolean;
}

/** Page frame: safe areas, reading direction, header, room for the mini player. */
export function Screen({ title, back, actions, scroll = true, refreshing, onRefresh, children, contentStyle, bleed }: ScreenProps) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { rtl } = useI18n();
  const playing = useStore(playerStore).item !== null;
  const bottom = insets.bottom + (playing ? MINI_PLAYER_HEIGHT + SPACE.sm : 0) + (bleed ? 0 : SPACE.xl);

  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, { paddingBottom: bottom }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={p.accent} colors={[p.accent]} /> : undefined}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, bleed ? null : styles.content, { paddingBottom: bleed ? 0 : bottom }, contentStyle]}>{children}</View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: p.bg, direction: rtl ? 'rtl' : 'ltr', paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {title !== undefined ? <Header title={title} back={back ?? true} actions={actions} /> : null}
      {body}
    </View>
  );
}

export function Header({ title, back = true, actions }: { title: string; back?: boolean; actions?: ReactNode }) {
  const p = usePalette();
  const { t, rtl } = useI18n();
  return (
    <View style={[styles.header, { borderBottomColor: p.line }]}>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          hitSlop={12}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
          style={({ pressed }) => [styles.headerBtn, { backgroundColor: pressed ? p.raised : p.surface, borderColor: p.line }]}
        >
          <Icon name="arrow-left" size={26} color={p.text} mirror={rtl} />
        </Pressable>
      ) : null}
      <Txt v="title" style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Txt>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

export function HeaderAction({ icon, label, onPress, active }: { icon: string; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.headerBtn, { backgroundColor: pressed ? p.raised : p.surface, borderColor: p.line }]}
    >
      <Icon name={icon} size={24} color={active ? p.accent : p.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.lg, gap: SPACE.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { flex: 1 },
  headerBtn: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: SPACE.sm },
});
