import { useSyncExternalStore } from 'react';
import { useStore } from '../../store';

const listeners = new Set<() => void>();
let timer: number | undefined;
function refresh() {
  for (const notify of listeners) notify();
}
function subscribe(notify: () => void) {
  if (!listeners.size) {
    timer = window.setInterval(refresh, 10000);
    document.addEventListener('visibilitychange', refresh);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

// Only the elapsed labels subscribe, and each label updates only when its minute changes.
export function ElapsedTime({ since }: { since: Date }) {
  const offset = useStore(state => state.serverTimeOffset);
  const start = new Date(since).getTime();
  const minutes = useSyncExternalStore(subscribe, () => Math.max(0, Math.floor((Date.now() + offset - start) / 60000)));
  if (!Number.isFinite(minutes)) return null;
  const elapsed = minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'min';
  return <time className="pdv-age" dateTime={new Date(start).toISOString()}>{minutes ? 'há ' + elapsed : 'agora'}</time>;
}
