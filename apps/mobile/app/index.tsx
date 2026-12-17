import { Redirect } from 'expo-router';
import { licenseStore } from '../src/lib/license';
import { useStore } from '../src/lib/store';

/** Gate: activation → expired notice → home. Free sections stay reachable in every state. */
export default function Gate() {
  const view = useStore(licenseStore);
  if (view.phase === 'loading') return null;
  if (view.phase === 'unactivated') return <Redirect href="/activate" />;
  if (view.access === 'none') return <Redirect href="/expired" />;
  return <Redirect href="/home" />;
}
