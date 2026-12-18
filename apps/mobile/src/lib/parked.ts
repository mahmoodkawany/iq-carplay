import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as IqcDevice from '../../modules/iqc-device';
import { prefsStore } from './prefs';
import { useStore } from './store';

/**
 * Video and browsing on a car's own screen: only while parked, and only if the user turned it on
 * (Settings › Car look). On a phone nothing changes (the SafetyGate still asks once per launch).
 *
 * - Android Automotive OS (the app runs on the car itself): the car says when it is moving
 *   (CarUxRestrictionsManager, via the native module); content stops at once.
 * - Android Auto (phone projection): Google has not opened video/browser apps yet; when it does,
 *   Android Auto pauses the app while driving and the screens below stop on that pause.
 */
export const onCarScreen = IqcDevice.isAutomotive();

export type ParkedState = 'ok' | 'driving' | 'disabled';

/** Polls the car only on a car screen; a phone never calls the car service. */
export function useParkedState(): ParkedState {
  const enabled = useStore(prefsStore).car.parkedVideo;
  const [driving, setDriving] = useState(() => onCarScreen && IqcDevice.carUxRestricted() !== false);

  useEffect(() => {
    if (!onCarScreen) return;
    const check = () => setDriving(IqcDevice.carUxRestricted() !== false);
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, []);

  if (!onCarScreen) return 'ok';
  if (!enabled) return 'disabled';
  return driving ? 'driving' : 'ok';
}

/** False while the app is in the background (or paused by the car): players and pages unmount. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s: AppStateStatus) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}
