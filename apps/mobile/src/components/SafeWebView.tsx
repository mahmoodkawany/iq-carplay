import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { useI18n } from '../i18n/use';
import { hostAllowed } from '../lib/hosts';
import { openExternal } from '../lib/links';
import { SPACE, usePalette } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Failure } from './StateView';
import { Txt } from './Txt';

/**
 * In-app browser limited to the hosts the admin allowed; any other link opens in the phone's
 * browser. No JavaScript is injected and no page content is read by the app.
 */
export function SafeWebView({ url, allowedHosts }: { url: string; allowedHosts: string[] }) {
  const p = usePalette();
  const { t, rtl } = useI18n();
  // WebView<P = undefined> would make its props `never`; an empty object keeps them intact
  const ref = useRef<WebView<object>>(null);
  const [nav, setNav] = useState<{ back: boolean; forward: boolean; url: string }>({ back: false, forward: false, url });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.preview}>
        <Icon name="web" size={48} color={p.faint} />
        <Txt tone="dim" align="center">{t('web.preview_only')}</Txt>
        <Button kind="secondary" icon="open-in-new" label={t('common.open_outside')} onPress={() => openExternal(url)} />
      </View>
    );
  }

  const onRequest = (req: { url: string; isTopFrame?: boolean }) => {
    if (req.url.startsWith('about:') || req.url.startsWith('blob:')) return true;
    if (hostAllowed(req.url, allowedHosts)) return true;
    if (req.isTopFrame === false) return true; // embedded frames (players, consent) stay inside the page
    if (/^https?:\/\//i.test(req.url)) openExternal(req.url);
    return false;
  };

  return (
    <View style={styles.flex}>
      <View style={[styles.toolbar, { backgroundColor: p.surface, borderBottomColor: p.line }]}>
        <ToolBtn icon="arrow-left" mirror={rtl} label={t('common.back')} disabled={!nav.back} onPress={() => ref.current?.goBack()} />
        <ToolBtn icon="arrow-right" mirror={rtl} label="→" disabled={!nav.forward} onPress={() => ref.current?.goForward()} />
        <ToolBtn icon="refresh" label={t('common.retry')} onPress={() => { setFailed(false); ref.current?.reload(); }} />
        <Txt v="caption" tone="dim" numberOfLines={1} style={styles.flex}>{hostOf(nav.url)}</Txt>
        {loading ? <ActivityIndicator color={p.accent} /> : null}
        <ToolBtn icon="open-in-new" label={t('common.open_outside')} onPress={() => openExternal(nav.url)} />
      </View>
      {failed ? (
        <Failure message={t('error.network')} onRetry={() => { setFailed(false); ref.current?.reload(); }} />
      ) : (
        <WebView
          ref={ref}
          source={{ uri: url }}
          style={[styles.flex, { backgroundColor: p.bg }]}
          originWhitelist={['https://*']}
          onShouldStartLoadWithRequest={onRequest}
          onNavigationStateChange={(n: WebViewNavigation) => setNav({ back: n.canGoBack, forward: n.canGoForward, url: n.url })}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => setFailed(true)}
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowsFullscreenVideo
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          thirdPartyCookiesEnabled={false}
          setBuiltInZoomControls={false}
          pullToRefreshEnabled
          webviewDebuggingEnabled={__DEV__}
        />
      )}
    </View>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function ToolBtn({ icon, label, onPress, disabled, mirror }: { icon: string; label: string; onPress: () => void; disabled?: boolean; mirror?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.tool, { backgroundColor: pressed ? p.raised : 'transparent', opacity: disabled ? 0.35 : 1 }]}
    >
      <Icon name={icon} size={24} color={p.text} mirror={mirror} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, paddingHorizontal: SPACE.sm, height: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  tool: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  preview: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.md, padding: SPACE.xl },
});
