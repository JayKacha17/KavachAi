export type NotifSeverity = 'info' | 'warn' | 'critical' | 'verified';

export interface AppNotificationItem {
  id: string;
  title: string;
  body: string;
  severity: NotifSeverity;
  ts: number;
  read: boolean;
  source: string;
}

const NOTIFIED_BROWSER_IDS = new Set<string>();

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function playAlertChime(severity: NotifSeverity): void {
  try {
    if ('vibrate' in navigator && (severity === 'critical' || severity === 'verified')) {
      navigator.vibrate(severity === 'critical' ? [180, 90, 180] : [120]);
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = severity === 'critical' ? 880 : severity === 'verified' ? 660 : 520;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Autoplay/audio policies may block sound before gesture — safe no-op
  }
}

export async function sendBrowserNotification(
  id: string,
  title: string,
  body: string,
  severity: NotifSeverity = 'info'
): Promise<boolean> {
  if (NOTIFIED_BROWSER_IDS.has(id)) return false;
  if (getBrowserNotificationPermission() !== 'granted') return false;
  NOTIFIED_BROWSER_IDS.add(id);

  const options: NotificationOptions = {
    body,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: id,
    requireInteraction: severity === 'critical'
  };

  try {
    // Prefer Service Worker notification when installed as PWA / SW active
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
