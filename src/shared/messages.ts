import type { PageStatus, Theme } from './types';

export type TintMessage =
  | { type: 'TINT_APPLY_THEME'; theme: Theme; forceOnDark?: boolean }
  | { type: 'TINT_DISABLE' }
  | { type: 'TINT_GET_STATUS' }
  | { type: 'TINT_TOGGLE_SITE' }
  | { type: 'TINT_SETTINGS_UPDATED' };

export type TintResponse =
  | { ok: true; status: PageStatus }
  | { ok: false; error: string };

export function isRestrictedUrl(url?: string): { restricted: boolean; reason?: 'restricted' | 'pdf' } {
  if (!url) return { restricted: true, reason: 'restricted' };
  const lower = url.toLowerCase();
  if (lower.endsWith('.pdf') || lower.includes('.pdf?') || lower.includes('.pdf#')) {
    return { restricted: true, reason: 'pdf' };
  }
  const blockedPrefixes = [
    'chrome://',
    'chrome-extension://',
    'chrome-search://',
    'chrome-devtools://',
    'devtools://',
    'edge://',
    'about:',
    'view-source:',
    'chrome://newtab',
    'https://chrome.google.com/webstore',
    'https://chromewebstore.google.com',
    'https://microsoftedge.microsoft.com/addons',
  ];
  for (const prefix of blockedPrefixes) {
    if (lower.startsWith(prefix)) {
      return { restricted: true, reason: 'restricted' };
    }
  }
  return { restricted: false };
}

export function extractHostname(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
