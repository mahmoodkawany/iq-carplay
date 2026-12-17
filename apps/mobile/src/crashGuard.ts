import { Platform } from 'react-native';
import { showCrash } from '../modules/iqc-device';

/**
 * Loaded before everything else (index.ts). A fatal JavaScript error outside React
 * (module start-up, timers) would otherwise close the app with no message: on Android it
 * now opens the native crash screen with the error text, which the user can share with
 * support. Errors inside screens are still handled by the router's ErrorBoundary.
 */
type Handler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsLike {
  getGlobalHandler(): Handler;
  setGlobalHandler(handler: Handler): void;
}

export function describeError(error: unknown): string {
  const e = error as { name?: unknown; message?: unknown; stack?: unknown; componentStack?: unknown } | null;
  if (e && typeof e === 'object' && typeof e.message === 'string') {
    const name = typeof e.name === 'string' ? e.name : 'Error';
    const stack = typeof e.stack === 'string' ? e.stack : '';
    const extra = typeof e.componentStack === 'string' ? `\ncomponent stack:${e.componentStack}` : '';
    return `JS ${name}: ${e.message}\n${stack}${extra}`;
  }
  try {
    return `JS error: ${typeof error === 'string' ? error : JSON.stringify(error)}`;
  } catch {
    return `JS error: ${String(error)}`;
  }
}

const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;

if (Platform.OS === 'android' && errorUtils) {
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    if (isFatal) {
      try {
        if (showCrash(describeError(error))) return;
      } catch {
        // fall through to React Native's default handling
      }
    }
    previous(error, isFatal);
  });
}
