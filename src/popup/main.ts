import { contrastRatio, hexToRgba } from '../content/color';
import { extractHostname, isRestrictedUrl, type TintMessage, type TintResponse } from '../shared/messages';
import { ROLE_SWATCHES, createDefaultTheme, themeFromPreset } from '../shared/presets';
import {
  deleteSiteTheme,
  getSettings,
  resolveEffectiveTheme,
  saveSettings,
  saveSiteTheme,
} from '../shared/storage';
import type { PageStatus, Settings, Theme, ThemeColors } from '../shared/types';
import { openColorPicker } from './components/color-picker';
import { ICONS } from './components/icons';
import { renderOnboarding } from './components/onboarding';
import { renderPresetsRow, updateActivePresetCard } from './components/presets-row';

const appEl = document.getElementById('app') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;

let activeTabId: number | null = null;
let activeTabUrl = '';
let activeFavicon = '';
let hostname = '';
let settings: Settings;
let currentTheme: Theme = createDefaultTheme();
let undoTheme: Theme | null = null;
let pageStatus: PageStatus | null = null;
let debounceTimer: number | null = null;
let toastTimer: number | null = null;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 1800);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendToTab(message: TintMessage): Promise<TintResponse | null> {
  if (activeTabId === null) return null;
  try {
    return (await chrome.tabs.sendMessage(activeTabId, message)) as TintResponse;
  } catch {
    // Tab may have been open prior to extension install; inject content script on demand.
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTabId, allFrames: true },
        files: ['content/index.js'],
      });
      return (await chrome.tabs.sendMessage(activeTabId, message)) as TintResponse;
    } catch {
      return null;
    }
  }
}

function pushUndoSnapshot(): void {
  undoTheme = { ...currentTheme };
  const undoBtn = document.getElementById('btn-undo') as HTMLButtonElement | null;
  if (undoBtn) undoBtn.disabled = false;
}

function scheduleApply(save = true): void {
  if (debounceTimer !== null) clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(async () => {
    debounceTimer = null;
    if (save && hostname) {
      await saveSiteTheme(hostname, currentTheme);
    }
    if (currentTheme.enabled) {
      await sendToTab({
        type: 'TINT_APPLY_THEME',
        theme: currentTheme,
        forceOnDark: true,
      });
    } else {
      await sendToTab({ type: 'TINT_DISABLE' });
    }
  }, 50);
}

function renderRestrictedState(reason?: 'restricted' | 'pdf'): void {
  const title = reason === 'pdf' ? "Tint can't restyle PDFs yet" : "Tint can't run on this page";
  const body =
    reason === 'pdf'
      ? 'Browser PDF viewers restrict extensions. Open any regular website to apply a theme.'
      : 'Browser pages like chrome://, the Web Store, and new tabs are protected from extensions.';

  appEl.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">${ICONS.shield}</div>
      <h2>${title}</h2>
      <p>${body}</p>
      <button type="button" class="secondary-btn" id="open-options-empty">Open Settings</button>
    </div>
  `;
  document.getElementById('open-options-empty')?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

function updateContrastBadge(): void {
  const badge = document.getElementById('contrast-badge');
  if (!badge) return;
  const ratio = contrastRatio(hexToRgba(currentTheme.text), hexToRgba(currentTheme.background));
  const rounded = ratio.toFixed(1);
  const ok = ratio >= 4.5;
  badge.className = `contrast-badge ${ok ? 'good' : 'warn'}`;
  badge.innerHTML = ok ? `Readable ${ICONS.check}` : `Low contrast ${ICONS.warn}`;
  badge.title = `Contrast ratio: ${rounded}:1 (${ratio >= 7 ? 'WCAG AAA' : ratio >= 4.5 ? 'WCAG AA' : 'Below AA 4.5:1'})`;
}

function syncColorControls(): void {
  const keys: Array<keyof ThemeColors> = [
    'background',
    'text',
    'accent',
    'surface',
    'mutedText',
    'link',
    'border',
  ];
  for (const key of keys) {
    const chip = document.querySelector(`[data-chip="${key}"]`) as HTMLElement | null;
    const hex = document.querySelector(`[data-hex="${key}"]`) as HTMLElement | null;
    if (chip) chip.style.background = currentTheme[key];
    if (hex) hex.textContent = currentTheme[key].toUpperCase();
  }

  const contrastSlider = document.getElementById('slider-contrast') as HTMLInputElement | null;
  const accentSlider = document.getElementById('slider-accent') as HTMLInputElement | null;
  const imageSlider = document.getElementById('slider-image') as HTMLInputElement | null;

  if (contrastSlider) {
    contrastSlider.value = String(Math.round(currentTheme.contrastBoost * 100));
    const out = document.getElementById('val-contrast');
    if (out) out.textContent = `${Math.round(currentTheme.contrastBoost * 100)}%`;
  }
  if (accentSlider) {
    accentSlider.value = String(Math.round(currentTheme.accentStrength * 100));
    const out = document.getElementById('val-accent');
    if (out) out.textContent = `${Math.round(currentTheme.accentStrength * 100)}%`;
  }
  if (imageSlider) {
    const brightnessPct = Math.round((1 - currentTheme.imageDim * 0.2) * 100);
    imageSlider.value = String(brightnessPct);
    const out = document.getElementById('val-image');
    if (out) out.textContent = `${brightnessPct}%`;
  }

  const presetsEl = document.getElementById('presets-row');
  if (presetsEl) updateActivePresetCard(presetsEl, currentTheme.preset);

  const toggleEl = document.getElementById('site-toggle') as HTMLInputElement | null;
  if (toggleEl) toggleEl.checked = currentTheme.enabled;

  const controlsArea = document.getElementById('controls-area');
  if (controlsArea) controlsArea.classList.toggle('disabled', !currentTheme.enabled);

  updateContrastBadge();
}

function buildColorRow(key: keyof ThemeColors, label: string): string {
  const val = currentTheme[key];
  return `
    <div class="color-row">
      <span class="color-row-label">${label}</span>
      <button type="button" class="swatch-trigger" data-picker="${key}" aria-label="Change ${label} color, currently ${val}">
        <span class="swatch-chip" data-chip="${key}" style="background:${val};"></span>
        <span class="swatch-hex" data-hex="${key}">${val.toUpperCase()}</span>
      </button>
    </div>
  `;
}

function renderPopup(): void {
  const brightnessPct = Math.round((1 - currentTheme.imageDim * 0.2) * 100);
  const showDarkNotice = Boolean(pageStatus?.isAlreadyDark && !currentTheme.enabled);

  appEl.innerHTML = `
    <header class="header">
      <div class="site-meta">
        <div class="favicon-wrap" id="favicon-wrap">${ICONS.globe}</div>
        <div class="site-text">
          <div class="site-host" title="${escapeHtml(hostname)}">${escapeHtml(hostname || 'Current site')}</div>
          <div class="site-sub">
            <span id="contrast-badge" class="contrast-badge good">Readable ${ICONS.check}</span>
          </div>
        </div>
      </div>
      <label class="toggle" title="Toggle Tint for ${escapeHtml(hostname)} (Alt+Shift+D)">
        <input type="checkbox" id="site-toggle" ${currentTheme.enabled ? 'checked' : ''} aria-label="Enable Tint on ${escapeHtml(hostname)}" />
        <span class="toggle-track"><span class="toggle-thumb"></span></span>
      </label>
    </header>

    ${showDarkNotice ? `<div class="note-banner">${ICONS.moon}<span>This site already looks dark — toggle on to customize it.</span></div>` : ''}

    <div id="controls-area" class="controls-area ${currentTheme.enabled ? '' : 'disabled'}">
      <div id="presets-row" class="presets-scroll" role="group" aria-label="Theme presets"></div>

      <section class="card" aria-label="Main colors">
        ${buildColorRow('background', 'Background')}
        ${buildColorRow('text', 'Text')}
        ${buildColorRow('accent', 'Accent')}
      </section>

      <section class="card sliders-card" aria-label="Theme adjustments">
        <div class="slider-row">
          <div class="slider-head">
            <label class="slider-label" for="slider-contrast">Contrast</label>
            <span class="slider-val" id="val-contrast">${Math.round(currentTheme.contrastBoost * 100)}%</span>
          </div>
          <input id="slider-contrast" class="range" type="range" min="0" max="100" value="${Math.round(currentTheme.contrastBoost * 100)}" />
        </div>

        <div class="slider-row">
          <div class="slider-head">
            <label class="slider-label" for="slider-accent">Accent strength</label>
            <span class="slider-val" id="val-accent">${Math.round(currentTheme.accentStrength * 100)}%</span>
          </div>
          <input id="slider-accent" class="range" type="range" min="0" max="100" value="${Math.round(currentTheme.accentStrength * 100)}" />
        </div>

        <div class="slider-row">
          <div class="slider-head">
            <label class="slider-label" for="slider-image">Image brightness</label>
            <span class="slider-val" id="val-image">${brightnessPct}%</span>
          </div>
          <input id="slider-image" class="range" type="range" min="80" max="100" value="${brightnessPct}" />
        </div>
      </section>

      <section class="card" aria-label="Advanced colors">
        <button type="button" class="accordion-trigger" id="adv-toggle" aria-expanded="false" aria-controls="adv-panel">
          <span>Advanced colors</span>
          ${ICONS.chevronDown}
        </button>
        <div id="adv-panel" class="accordion-panel">
          ${buildColorRow('surface', 'Surface')}
          ${buildColorRow('mutedText', 'Muted text')}
          ${buildColorRow('link', 'Link')}
          ${buildColorRow('border', 'Border')}
        </div>
      </section>
    </div>

    <footer class="footer">
      <div class="footer-top">
        <label for="apply-all-toggle">
          <span>Apply to all sites</span>
        </label>
        <label class="toggle sm">
          <input type="checkbox" id="apply-all-toggle" ${settings.applyToAllSites ? 'checked' : ''} aria-label="Apply theme to all sites by default" />
          <span class="toggle-track"><span class="toggle-thumb"></span></span>
        </label>
      </div>
      <div class="footer-actions">
        <button type="button" class="action-btn" id="btn-reset" title="Reset this site's theme">${ICONS.reset}<span>Reset</span></button>
        <button type="button" class="action-btn" id="btn-undo" title="Undo last change" ${undoTheme ? '' : 'disabled'}>${ICONS.undo}<span>Undo</span></button>
        <button type="button" class="action-btn" id="btn-copy" title="Copy theme JSON">${ICONS.copy}<span>Copy</span></button>
        <button type="button" class="action-btn" id="btn-settings" title="Open Tint Settings">${ICONS.settings}<span>Settings</span></button>
      </div>
    </footer>
  `;

  // Load tab favicon without external network requests
  const favWrap = document.getElementById('favicon-wrap');
  if (favWrap && activeFavicon && /^https?:|^data:image\//.test(activeFavicon)) {
    const img = document.createElement('img');
    img.src = activeFavicon;
    img.alt = '';
    img.addEventListener('error', () => {
      favWrap.innerHTML = ICONS.globe;
    });
    favWrap.innerHTML = '';
    favWrap.appendChild(img);
  }

  // Presets row
  const presetsEl = document.getElementById('presets-row') as HTMLElement;
  renderPresetsRow(presetsEl, currentTheme.preset, (preset) => {
    pushUndoSnapshot();
    currentTheme = themeFromPreset(preset, true);
    syncColorControls();
    scheduleApply();
  });

  // Main toggle
  const siteToggle = document.getElementById('site-toggle') as HTMLInputElement;
  siteToggle.addEventListener('change', () => {
    pushUndoSnapshot();
    currentTheme = { ...currentTheme, enabled: siteToggle.checked };
    syncColorControls();
    scheduleApply();
  });

  // Color pickers (main + advanced)
  const labelMap: Record<keyof ThemeColors, string> = {
    background: 'Background',
    text: 'Text',
    accent: 'Accent',
    surface: 'Surface',
    mutedText: 'Muted text',
    link: 'Link',
    border: 'Border',
  };

  appEl.querySelectorAll<HTMLButtonElement>('[data-picker]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.picker as keyof ThemeColors;
      pushUndoSnapshot();
      openColorPicker({
        label: labelMap[key],
        initialHex: currentTheme[key],
        swatches: ROLE_SWATCHES[key],
        anchor: btn,
        onChange: (hex) => {
          currentTheme = {
            ...currentTheme,
            enabled: true,
            preset: undefined,
            [key]: hex,
          };
          syncColorControls();
          scheduleApply();
        },
      });
    });
  });

  // Sliders
  const contrastSlider = document.getElementById('slider-contrast') as HTMLInputElement;
  contrastSlider.addEventListener('pointerdown', pushUndoSnapshot);
  contrastSlider.addEventListener('input', () => {
    const val = parseInt(contrastSlider.value, 10) / 100;
    currentTheme = { ...currentTheme, enabled: true, contrastBoost: val };
    const out = document.getElementById('val-contrast');
    if (out) out.textContent = `${contrastSlider.value}%`;
    syncColorControls();
    scheduleApply();
  });

  const accentSlider = document.getElementById('slider-accent') as HTMLInputElement;
  accentSlider.addEventListener('pointerdown', pushUndoSnapshot);
  accentSlider.addEventListener('input', () => {
    const val = parseInt(accentSlider.value, 10) / 100;
    currentTheme = { ...currentTheme, enabled: true, accentStrength: val };
    const out = document.getElementById('val-accent');
    if (out) out.textContent = `${accentSlider.value}%`;
    syncColorControls();
    scheduleApply();
  });

  const imageSlider = document.getElementById('slider-image') as HTMLInputElement;
  imageSlider.addEventListener('pointerdown', pushUndoSnapshot);
  imageSlider.addEventListener('input', () => {
    const brightness = parseInt(imageSlider.value, 10);
    const dim = (100 - brightness) / 20; // 100% -> 0, 80% -> 1
    currentTheme = { ...currentTheme, enabled: true, imageDim: Math.max(0, Math.min(1, dim)) };
    const out = document.getElementById('val-image');
    if (out) out.textContent = `${brightness}%`;
    syncColorControls();
    scheduleApply();
  });

  // Advanced accordion
  const advToggle = document.getElementById('adv-toggle') as HTMLButtonElement;
  const advPanel = document.getElementById('adv-panel') as HTMLElement;
  advToggle.addEventListener('click', () => {
    const expanded = advToggle.getAttribute('aria-expanded') === 'true';
    advToggle.setAttribute('aria-expanded', String(!expanded));
    advPanel.classList.toggle('open', !expanded);
  });

  // Apply to all sites switch
  const applyAllToggle = document.getElementById('apply-all-toggle') as HTMLInputElement;
  applyAllToggle.addEventListener('change', async () => {
    settings = {
      ...settings,
      applyToAllSites: applyAllToggle.checked,
      defaultTheme: applyAllToggle.checked ? { ...currentTheme, enabled: true } : settings.defaultTheme,
    };
    await saveSettings(settings);
    await sendToTab({ type: 'TINT_SETTINGS_UPDATED' });
    showToast(applyAllToggle.checked ? 'Default theme applied to all sites' : 'Per-site mode enabled');
  });

  // Reset site
  document.getElementById('btn-reset')?.addEventListener('click', async () => {
    pushUndoSnapshot();
    await deleteSiteTheme(hostname);
    const resolved = await resolveEffectiveTheme(hostname);
    currentTheme = resolved.theme;
    syncColorControls();
    if (currentTheme.enabled) {
      await sendToTab({ type: 'TINT_APPLY_THEME', theme: currentTheme, forceOnDark: false });
    } else {
      await sendToTab({ type: 'TINT_DISABLE' });
    }
    showToast('Reset site theme');
  });

  // Undo (one level)
  document.getElementById('btn-undo')?.addEventListener('click', () => {
    if (!undoTheme) return;
    const prev = undoTheme;
    undoTheme = null;
    currentTheme = prev;
    const undoBtn = document.getElementById('btn-undo') as HTMLButtonElement | null;
    if (undoBtn) undoBtn.disabled = true;
    syncColorControls();
    scheduleApply();
    showToast('Undid last change');
  });

  // Copy theme
  document.getElementById('btn-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentTheme, null, 2));
      showToast('Theme copied to clipboard');
    } catch {
      showToast('Could not copy theme');
    }
  });

  // Settings link
  document.getElementById('btn-settings')?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  updateContrastBadge();
}

async function init(): Promise<void> {
  settings = await getSettings();

  if (!settings.onboardingSeen) {
    renderOnboarding(appEl, async () => {
      settings = { ...settings, onboardingSeen: true };
      await saveSettings(settings);
      await loadActiveTabAndRender();
    });
    return;
  }

  await loadActiveTabAndRender();
}

async function loadActiveTabAndRender(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab?.id ?? null;
  activeTabUrl = tab?.url ?? '';
  activeFavicon = tab?.favIconUrl ?? '';

  const restriction = isRestrictedUrl(activeTabUrl);
  if (restriction.restricted) {
    renderRestrictedState(restriction.reason);
    return;
  }

  hostname = extractHostname(activeTabUrl);
  if (!hostname) {
    renderRestrictedState('restricted');
    return;
  }

  const resolved = await resolveEffectiveTheme(hostname);
  currentTheme = resolved.theme;

  const statusRes = await sendToTab({ type: 'TINT_GET_STATUS' });
  if (statusRes?.ok) {
    pageStatus = statusRes.status;
  }

  renderPopup();
}

void init();
