import type { EarlyThemeCache, ExportBundle, Settings, Theme } from './types';
import { createDefaultTheme } from './presets';

export const SITE_KEY_PREFIX = 'site:';
export const EARLY_KEY_PREFIX = 'early:';
export const SETTINGS_KEY = 'settings';

export function siteStorageKey(hostname: string): string {
  return `${SITE_KEY_PREFIX}${normalizeHost(hostname)}`;
}

export function earlyStorageKey(hostname: string): string {
  return `${EARLY_KEY_PREFIX}${normalizeHost(hostname)}`;
}

export function normalizeHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
}

export function createDefaultSettings(): Settings {
  return {
    defaultTheme: createDefaultTheme(),
    applyToAllSites: false,
    onboardingSeen: false,
  };
}

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function sanitizeTheme(input: unknown, fallback?: Theme): Theme {
  const base = fallback ?? createDefaultTheme();
  if (!input || typeof input !== 'object') return { ...base };
  const raw = input as Partial<Theme>;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    preset: typeof raw.preset === 'string' ? raw.preset : undefined,
    background: isHexColor(raw.background) ? raw.background.toLowerCase() : base.background,
    surface: isHexColor(raw.surface) ? raw.surface.toLowerCase() : base.surface,
    text: isHexColor(raw.text) ? raw.text.toLowerCase() : base.text,
    mutedText: isHexColor(raw.mutedText) ? raw.mutedText.toLowerCase() : base.mutedText,
    accent: isHexColor(raw.accent) ? raw.accent.toLowerCase() : base.accent,
    link: isHexColor(raw.link) ? raw.link.toLowerCase() : base.link,
    border: isHexColor(raw.border) ? raw.border.toLowerCase() : base.border,
    accentStrength: clamp01(raw.accentStrength, base.accentStrength),
    imageDim: clamp01(raw.imageDim, base.imageDim),
    contrastBoost: clamp01(raw.contrastBoost, base.contrastBoost),
  };
}

function computeIsDarkHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

export function toEarlyCache(theme: Theme): EarlyThemeCache {
  return {
    enabled: theme.enabled,
    background: theme.background,
    text: theme.text,
    surface: theme.surface,
    isDark: computeIsDarkHex(theme.background),
  };
}

export async function getSettings(): Promise<Settings> {
  const defaults = createDefaultSettings();
  const data = await chrome.storage.sync.get(SETTINGS_KEY);
  const raw = data[SETTINGS_KEY] as Partial<Settings> | undefined;
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    defaultTheme: sanitizeTheme(raw.defaultTheme, defaults.defaultTheme),
    applyToAllSites: typeof raw.applyToAllSites === 'boolean' ? raw.applyToAllSites : false,
    onboardingSeen: typeof raw.onboardingSeen === 'boolean' ? raw.onboardingSeen : false,
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ [SETTINGS_KEY]: settings });
  // Update global early cache for applyToAllSites
  await chrome.storage.local.set({
    [earlyStorageKey('*')]: settings.applyToAllSites ? toEarlyCache(settings.defaultTheme) : null,
  });
}

export async function getSiteTheme(hostname: string): Promise<Theme | null> {
  const host = normalizeHost(hostname);
  if (!host) return null;
  const key = siteStorageKey(host);
  const data = await chrome.storage.sync.get(key);
  if (!data[key]) return null;
  return sanitizeTheme(data[key]);
}

export async function saveSiteTheme(hostname: string, theme: Theme): Promise<void> {
  const host = normalizeHost(hostname);
  if (!host) return;
  const clean = sanitizeTheme(theme);
  await chrome.storage.sync.set({ [siteStorageKey(host)]: clean });
  await chrome.storage.local.set({ [earlyStorageKey(host)]: toEarlyCache(clean) });
}

export async function deleteSiteTheme(hostname: string): Promise<void> {
  const host = normalizeHost(hostname);
  if (!host) return;
  await chrome.storage.sync.remove(siteStorageKey(host));
  await chrome.storage.local.remove(earlyStorageKey(host));
}

export async function resolveEffectiveTheme(hostname: string): Promise<{
  theme: Theme;
  source: 'site' | 'global' | 'none';
  settings: Settings;
}> {
  const [settings, siteTheme] = await Promise.all([getSettings(), getSiteTheme(hostname)]);
  if (siteTheme) {
    return { theme: siteTheme, source: 'site', settings };
  }
  if (settings.applyToAllSites && settings.defaultTheme.enabled) {
    return { theme: { ...settings.defaultTheme, enabled: true }, source: 'global', settings };
  }
  return { theme: { ...settings.defaultTheme, enabled: false }, source: 'none', settings };
}

export async function getEarlyThemeCache(hostname: string): Promise<EarlyThemeCache | null> {
  const host = normalizeHost(hostname);
  const siteKey = earlyStorageKey(host);
  const globalKey = earlyStorageKey('*');
  const data = await chrome.storage.local.get([siteKey, globalKey]);
  const siteCache = data[siteKey] as EarlyThemeCache | undefined;
  if (siteCache && typeof siteCache === 'object') return siteCache;
  const globalCache = data[globalKey] as EarlyThemeCache | null | undefined;
  if (globalCache && typeof globalCache === 'object' && globalCache.enabled) return globalCache;
  return null;
}

export async function getAllSiteThemes(): Promise<Record<string, Theme>> {
  const all = await chrome.storage.sync.get(null);
  const sites: Record<string, Theme> = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(SITE_KEY_PREFIX)) {
      const host = key.slice(SITE_KEY_PREFIX.length);
      if (host) sites[host] = sanitizeTheme(value);
    }
  }
  return sites;
}

export async function exportAllData(): Promise<ExportBundle> {
  const [settings, sites] = await Promise.all([getSettings(), getAllSiteThemes()]);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    sites,
  };
}

export async function importAllData(raw: unknown): Promise<{ siteCount: number }> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON format: expected an object.');
  }
  const bundle = raw as Partial<ExportBundle>;
  if (!bundle.sites || typeof bundle.sites !== 'object') {
    throw new Error('Invalid backup file: missing "sites" object.');
  }
  const defaults = createDefaultSettings();
  const nextSettings: Settings = bundle.settings
    ? {
        defaultTheme: sanitizeTheme(bundle.settings.defaultTheme, defaults.defaultTheme),
        applyToAllSites: Boolean(bundle.settings.applyToAllSites),
        onboardingSeen: true,
      }
    : await getSettings();

  const syncPayload: Record<string, unknown> = { [SETTINGS_KEY]: nextSettings };
  const localPayload: Record<string, unknown> = {
    [earlyStorageKey('*')]: nextSettings.applyToAllSites
      ? toEarlyCache(nextSettings.defaultTheme)
      : null,
  };

  let siteCount = 0;
  for (const [rawHost, rawTheme] of Object.entries(bundle.sites)) {
    const host = normalizeHost(rawHost);
    if (!host) continue;
    const theme = sanitizeTheme(rawTheme);
    syncPayload[siteStorageKey(host)] = theme;
    localPayload[earlyStorageKey(host)] = toEarlyCache(theme);
    siteCount++;
  }

  await chrome.storage.sync.set(syncPayload);
  await chrome.storage.local.set(localPayload);
  return { siteCount };
}

export async function resetEverything(): Promise<void> {
  await Promise.all([chrome.storage.sync.clear(), chrome.storage.local.clear()]);
}
