import type { RealtimeAdminAlert } from '../shared/types.ts';
import { apiRequest } from './api.ts';

// Web Audio API Luxury Alert Chime (instant, zero external assets, no network delay)
export function playAlertChime(): void {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    // First tone: 587Hz (D5) rising smoothly to 880Hz (A5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.28, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.38);

    // Second resonant chime tone: 1046.5Hz (C6) gold harmonic with sustain
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1046.5, now + 0.12);
    gain2.gain.setValueAtTime(0, now + 0.12);
    gain2.gain.linearRampToValueAtTime(0.22, now + 0.14);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.65);
  } catch (err) {
    console.warn('Audio chime playback failed:', err);
  }
}

// Request Notification Permission & Register Service Worker
export async function setupAdminWebPush(apiToken: string): Promise<{ granted: boolean; token?: string; error?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { granted: false, error: 'Web Push Notifications are not supported in this browser.' };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { granted: false, error: 'Notification permission was not granted by the browser.' };
    }

    // Register admin alert service worker
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.register('/sw-admin.js', { scope: '/' }).catch((e) => {
        console.warn('Admin ServiceWorker registration non-fatal notice:', e);
      });
    }

    // Create or retrieve persistent device FCM token identifier (stored in browser localStorage only)
    let deviceToken = localStorage.getItem('ab_admin_fcm_token');
    if (!deviceToken) {
      deviceToken = `fcm_web_${crypto.randomUUID()}`;
      localStorage.setItem('ab_admin_fcm_token', deviceToken);
    }

    // Send token to server
    await apiRequest('/api/admin/alerts/fcm-token', {
      method: 'POST',
      token: apiToken,
      body: { token: deviceToken },
    });

    return { granted: true, token: deviceToken };
  } catch (err) {
    return {
      granted: false,
      error: err instanceof Error ? err.message : 'Failed to register Web Push token.',
    };
  }
}

// Trigger high-priority browser notification with vibration and deep-link click handling
export function showBrowserNotification(
  alert: RealtimeAdminAlert,
  onNavigate?: (section: 'deposits' | 'withdrawals' | 'support' | 'settings') => void
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title = `🔔 ${alert.title}`;
  const options = {
    body: alert.message,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: alert.id,
    renotify: true,
    data: { targetSection: alert.targetSection },
  } as NotificationOptions;

  // Try service worker notification first
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(title, options);
    }).catch(() => {
      spawnWindowNotification(title, options, alert.targetSection, onNavigate);
    });
  } else {
    spawnWindowNotification(title, options, alert.targetSection, onNavigate);
  }
}

function spawnWindowNotification(
  title: string,
  options: NotificationOptions,
  targetSection: 'deposits' | 'withdrawals' | 'support',
  onNavigate?: (section: 'deposits' | 'withdrawals' | 'support' | 'settings') => void
): void {
  try {
    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
      if (onNavigate) onNavigate(targetSection);
    };
  } catch {
    // Ignore notification spawn failures
  }
}
