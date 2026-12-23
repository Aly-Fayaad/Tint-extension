import { extractHostname, isRestrictedUrl, type TintMessage, type TintResponse } from '../shared/messages';
import { createDefaultTheme } from '../shared/presets';
import {
  getEarlyThemeCache,
  resolveEffectiveTheme,
  saveSiteTheme,
} from '../shared/storage';
import type { PageStatus, Theme } from '../shared/types';
import { injectEarlyStyle, removeEarlyStyle } from './early.css';
import { TintEngine } from './engine';

const hostname = extractHostname(location.href) || (location.ancestorOrigins?.[0] ? extractHostname(location.ancestorOrigins[0]) : '');
const restriction = isRestrictedUrl(location.href);

let engine: TintEngine | null = null;
let currentTheme: Theme = { ...createDefaultTheme(), enabled: false };
let lastAppliedSignature = '';

function themeSignature(theme: Theme): string {
  return JSON.stringify(theme);
}

function buildStatus(): PageStatus {
  const engineStatus = engine?.getStatus();
  return {
    supported: !restriction.restricted,
    reason: restriction.reason,
    hostname,
    isAlreadyDark: engineStatus?.isAlreadyDark ?? false,
    isActive: engineStatus?.isActive ?? false,
    appliedCount: engineStatus?.appliedCount ?? 0,
    skippedReason: engineStatus?.skippedReason,
    theme: engineStatus?.theme ?? currentTheme,
  };
}

async function boot(): Promise<void> {
  if (restriction.restricted || !hostname) return;

  // Step 1: Fast pre-paint injection from chrome.storage.local cache to avoid white flash
  try {
    const early = await getEarlyThemeCache(hostname);
    if (early && early.enabled) {
      injectEarlyStyle(early);
    }
  } catch {
    // Ignore storage read errors in sandboxed iframes
  }

  // Step 2: Resolve authoritative theme from chrome.storage.sync
  let resolvedTheme: Theme;
  let source: 'site' | 'global' | 'none';
  try {
    const resolved = await resolveEffectiveTheme(hostname);
    resolvedTheme = resolved.theme;
    source = resolved.source;
  } catch {
    removeEarlyStyle();
    return;
  }

  currentTheme = resolvedTheme;
  lastAppliedSignature = themeSignature(resolvedTheme);
  engine = new TintEngine(resolvedTheme);

  const runFullEngine = () => {
    if (!engine) return;
    if (resolvedTheme.enabled) {
      // Explicit per-site theme applies immediately; global default skips already-dark sites
      engine.apply(resolvedTheme, { forceOnDark: source === 'site' });
    } else {
      removeEarlyStyle();
      engine.detectAlreadyDark();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runFullEngine, { once: true });
  } else {
    runFullEngine();
  }
}

async function handleMessage(message: TintMessage): Promise<TintResponse> {
  if (restriction.restricted) {
    return {
      ok: true,
      status: {
        supported: false,
        reason: restriction.reason,
        hostname,
        isAlreadyDark: false,
        isActive: false,
        appliedCount: 0,
        skippedReason: 'restricted',
        theme: currentTheme,
      },
    };
  }

  if (!engine) {
    engine = new TintEngine(currentTheme);
  }

  switch (message.type) {
    case 'TINT_GET_STATUS': {
      if (!engine.getStatus().isActive) {
        engine.detectAlreadyDark();
      }
      return { ok: true, status: buildStatus() };
    }
    case 'TINT_APPLY_THEME': {
      currentTheme = message.theme;
      lastAppliedSignature = themeSignature(message.theme);
      engine.apply(message.theme, { forceOnDark: message.forceOnDark ?? true });
      return { ok: true, status: buildStatus() };
    }
    case 'TINT_DISABLE': {
      currentTheme = { ...currentTheme, enabled: false };
      lastAppliedSignature = themeSignature(currentTheme);
      engine.disable();
      return { ok: true, status: buildStatus() };
    }
    case 'TINT_TOGGLE_SITE': {
      const resolved = await resolveEffectiveTheme(hostname);
      const nextTheme: Theme = {
        ...resolved.theme,
        enabled: !engine.getStatus().isActive,
      };
      currentTheme = nextTheme;
      lastAppliedSignature = themeSignature(nextTheme);
      await saveSiteTheme(hostname, nextTheme);
      if (nextTheme.enabled) {
        engine.apply(nextTheme, { forceOnDark: true });
      } else {
        engine.disable();
      }
      return { ok: true, status: buildStatus() };
    }
    case 'TINT_SETTINGS_UPDATED': {
      const resolved = await resolveEffectiveTheme(hostname);
      currentTheme = resolved.theme;
      lastAppliedSignature = themeSignature(resolved.theme);
      if (resolved.theme.enabled) {
        engine.apply(resolved.theme, { forceOnDark: resolved.source === 'site' });
      } else {
        engine.disable();
      }
      return { ok: true, status: buildStatus() };
    }
  }
}

// Guard against duplicate listener registration if injected manually
const win = window as unknown as { __tintInitialized?: boolean };
if (!win.__tintInitialized) {
  win.__tintInitialized = true;

  chrome.runtime.onMessage.addListener((message: TintMessage, _sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) return false;
    handleMessage(message)
      .then((res) => sendResponse(res))
      .catch((err: unknown) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Unknown error',
        } satisfies TintResponse);
      });
    return true;
  });

  // React to theme updates from other tabs or the Options page
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync' || restriction.restricted || !hostname) return;
    const siteKey = `site:${hostname.toLowerCase()}`;
    if (!(siteKey in changes) && !('settings' in changes)) return;
    // Skip re-applying when we already just got an imperative message (unless changed externally)
    resolveEffectiveTheme(hostname)
      .then(({ theme, source }) => {
        const sig = themeSignature(theme);
        if (sig === lastAppliedSignature) return;
        lastAppliedSignature = sig;
        if (!engine) engine = new TintEngine(theme);
        currentTheme = theme;
        if (theme.enabled) {
          engine.apply(theme, { forceOnDark: source === 'site' });
        } else {
          engine.disable();
        }
      })
      .catch(() => {});
  });

  void boot();
}
