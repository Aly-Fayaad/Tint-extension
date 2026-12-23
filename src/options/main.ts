import { ICONS } from '../popup/components/icons';
import { PRESETS, themeFromPreset } from '../shared/presets';
import {
  deleteSiteTheme,
  exportAllData,
  getAllSiteThemes,
  getSettings,
  importAllData,
  isHexColor,
  resetEverything,
  saveSettings,
  saveSiteTheme,
} from '../shared/storage';
import type { Settings, Theme, ThemeColors } from '../shared/types';

const appEl = document.getElementById('options-app') as HTMLElement;
const modalRoot = document.getElementById('modal-root') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;

let settings: Settings;
let sites: Record<string, Theme> = {};
let searchQuery = '';
let toastTimer: number | null = null;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function closeModal(): void {
  modalRoot.innerHTML = '';
}

function openEditModal(host: string, theme: Theme): void {
  const draft: Theme = { ...theme };
  const colorFields: Array<{ key: keyof ThemeColors; label: string }> = [
    { key: 'background', label: 'Background' },
    { key: 'surface', label: 'Surface' },
    { key: 'text', label: 'Text' },
    { key: 'mutedText', label: 'Muted text' },
    { key: 'accent', label: 'Accent' },
    { key: 'link', label: 'Link' },
    { key: 'border', label: 'Border' },
  ];

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="edit-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
        <div>
          <h3 id="edit-title">Edit ${escapeHtml(host)}</h3>
          <p>Update colors or pick a starting preset for this site.</p>
        </div>
        <div class="field">
          <label for="edit-preset">Quick preset</label>
          <select id="edit-preset">
            <option value="">Custom</option>
            ${PRESETS.map(
              (p) => `<option value="${p.id}" ${draft.preset === p.id ? 'selected' : ''}>${p.name}</option>`,
            ).join('')}
          </select>
        </div>
        <div class="field-grid">
          ${colorFields
            .map(
              (f) => `
            <div class="field">
              <label for="ef-${f.key}">${f.label}</label>
              <div class="color-field-row">
                <span class="color-dot-preview" id="ep-${f.key}" style="background:${draft[f.key]};"></span>
                <input id="ef-${f.key}" type="text" maxlength="7" value="${draft[f.key]}" data-key="${f.key}" />
              </div>
            </div>`,
            )
            .join('')}
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" id="edit-cancel">Cancel</button>
          <button type="button" class="btn primary" id="edit-save">Save changes</button>
        </div>
      </div>
    </div>
  `;

  const syncFields = () => {
    for (const f of colorFields) {
      const input = document.getElementById(`ef-${f.key}`) as HTMLInputElement | null;
      const dot = document.getElementById(`ep-${f.key}`);
      if (input) input.value = draft[f.key];
      if (dot) dot.style.background = draft[f.key];
    }
  };

  document.getElementById('edit-preset')?.addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    Object.assign(draft, themeFromPreset(preset, draft.enabled));
    syncFields();
  });

  modalRoot.querySelectorAll<HTMLInputElement>('[data-key]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.key as keyof ThemeColors;
      const val = input.value.trim().startsWith('#') ? input.value.trim() : `#${input.value.trim()}`;
      if (isHexColor(val)) {
        draft[key] = val.toLowerCase();
        draft.preset = undefined;
        const dot = document.getElementById(`ep-${key}`);
        if (dot) dot.style.background = val;
      }
    });
  });

  document.getElementById('edit-cancel')?.addEventListener('click', closeModal);
  document.getElementById('edit-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.getElementById('edit-save')?.addEventListener('click', async () => {
    await saveSiteTheme(host, draft);
    sites[host] = draft;
    closeModal();
    renderSitesList();
    showToast(`Saved theme for ${host}`);
  });
}

function openResetConfirmModal(): void {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="confirm-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div>
          <h3 id="confirm-title">Reset everything?</h3>
          <p>This removes all saved per-site themes and restores Tint's default settings. Consider exporting a backup first.</p>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" id="confirm-cancel">Cancel</button>
          <button type="button" class="btn danger" id="confirm-reset">Yes, reset everything</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('confirm-cancel')?.addEventListener('click', closeModal);
  document.getElementById('confirm-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.getElementById('confirm-reset')?.addEventListener('click', async () => {
    await resetEverything();
    settings = await getSettings();
    sites = await getAllSiteThemes();
    closeModal();
    render();
    showToast('All Tint settings cleared');
  });
}

function renderSitesList(): void {
  const listEl = document.getElementById('sites-list');
  const countEl = document.getElementById('sites-count');
  if (!listEl) return;

  const entries = Object.entries(sites)
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([host]) => host.toLowerCase().includes(searchQuery.toLowerCase()));

  if (countEl) {
    const total = Object.keys(sites).length;
    countEl.textContent = `${total} saved ${total === 1 ? 'site' : 'sites'}`;
  }

  if (entries.length === 0) {
    listEl.innerHTML = `<div class="empty-sites">${
      searchQuery
        ? `No saved sites match "${escapeHtml(searchQuery)}".`
        : 'No per-site themes yet. Open any website and click the Tint toolbar icon to customize it.'
    }</div>`;
    return;
  }

  listEl.innerHTML = entries
    .map(([host, theme]) => {
      const presetName = PRESETS.find((p) => p.id === theme.preset)?.name ?? 'Custom';
      return `
        <div class="site-row">
          <div class="site-info">
            <div class="site-preview" style="background:${theme.background};border-color:${theme.border};">
              <span class="sp-line" style="background:${theme.text};"></span>
              <span class="sp-accent" style="background:${theme.accent};"></span>
            </div>
            <div>
              <div class="site-name">${escapeHtml(host)}</div>
              <div class="site-status">${presetName} · ${theme.enabled ? 'Enabled' : 'Paused'}</div>
            </div>
          </div>
          <div class="site-actions">
            <label class="toggle" title="Enable/disable Tint on ${escapeHtml(host)}">
              <input type="checkbox" data-toggle-host="${escapeHtml(host)}" ${theme.enabled ? 'checked' : ''} aria-label="Enable Tint on ${escapeHtml(host)}" />
              <span class="toggle-track"><span class="toggle-thumb"></span></span>
            </label>
            <button type="button" class="btn sm" data-edit-host="${escapeHtml(host)}">Edit</button>
            <button type="button" class="btn sm danger" data-delete-host="${escapeHtml(host)}">Delete</button>
          </div>
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll<HTMLInputElement>('[data-toggle-host]').forEach((input) => {
    input.addEventListener('change', async () => {
      const host = input.dataset.toggleHost!;
      const updated = { ...sites[host], enabled: input.checked };
      sites[host] = updated;
      await saveSiteTheme(host, updated);
      renderSitesList();
    });
  });

  listEl.querySelectorAll<HTMLButtonElement>('[data-edit-host]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const host = btn.dataset.editHost!;
      openEditModal(host, sites[host]);
    });
  });

  listEl.querySelectorAll<HTMLButtonElement>('[data-delete-host]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const host = btn.dataset.deleteHost!;
      await deleteSiteTheme(host);
      delete sites[host];
      renderSitesList();
      showToast(`Removed ${host}`);
    });
  });
}

function render(): void {
  appEl.innerHTML = `
    <header class="page-header">
      <div class="brand">
        <div class="brand-mark">${ICONS.logo}</div>
        <div>
          <h1>Tint Settings</h1>
          <p>Manage saved sites, default theme, and backups. All data stays local or in your browser sync.</p>
        </div>
      </div>
    </header>

    <section class="section-card">
      <div class="section-head">
        <div>
          <h2>Global default theme</h2>
          <p>Used as the starting palette for new sites, or applied automatically everywhere.</p>
        </div>
        <label class="toggle" title="Apply default theme to all sites without custom settings">
          <input type="checkbox" id="global-apply-all" ${settings.applyToAllSites ? 'checked' : ''} aria-label="Apply to all sites" />
          <span class="toggle-track"><span class="toggle-thumb"></span></span>
        </label>
      </div>
      <div class="section-body">
        <div class="row-between">
          <span style="font-size:13px;color:var(--muted);">Apply to all sites automatically: <strong>${settings.applyToAllSites ? 'On' : 'Off'}</strong></span>
          <span style="font-size:12px;color:var(--muted);">Shortcut: <kbd>Alt+Shift+D</kbd></span>
        </div>
        <div class="preset-grid" id="default-presets">
          ${PRESETS.map(
            (p) => `
            <button type="button" class="preset-tile ${settings.defaultTheme.preset === p.id ? 'active' : ''}" data-default-preset="${p.id}">
              <div class="preset-bar" style="background:${p.colors.background};">
                <span class="pb-dot" style="background:${p.colors.accent};"></span>
                <span class="pb-line" style="background:${p.colors.text};"></span>
              </div>
              <span>${p.name}</span>
            </button>`,
          ).join('')}
        </div>
      </div>
    </section>

    <section class="section-card">
      <div class="section-head">
        <div>
          <h2>Saved sites</h2>
          <p id="sites-count">0 saved sites</p>
        </div>
        <input type="search" id="site-search" class="search-input" placeholder="Search hostnames…" value="${escapeHtml(searchQuery)}" aria-label="Search saved sites" />
      </div>
      <div id="sites-list" class="sites-list"></div>
    </section>

    <section class="section-card">
      <div class="section-head">
        <div>
          <h2>Backup &amp; data</h2>
          <p>Export all your themes as JSON, import a backup, or reset Tint.</p>
        </div>
      </div>
      <div class="section-body">
        <div class="row-between">
          <div class="btn-group">
            <button type="button" class="btn primary" id="btn-export">Export JSON</button>
            <button type="button" class="btn" id="btn-import">Import JSON</button>
            <input type="file" id="import-file" accept="application/json,.json" hidden />
          </div>
          <button type="button" class="btn danger" id="btn-reset-all">Reset everything</button>
        </div>
      </div>
    </section>
  `;

  // Global apply-to-all toggle
  document.getElementById('global-apply-all')?.addEventListener('change', async (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    settings = { ...settings, applyToAllSites: checked };
    await saveSettings(settings);
    render();
    showToast(checked ? 'Default theme will apply to all sites' : 'Per-site mode enabled');
  });

  // Default preset picker
  appEl.querySelectorAll<HTMLButtonElement>('[data-default-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const preset = PRESETS.find((p) => p.id === btn.dataset.defaultPreset);
      if (!preset) return;
      settings = { ...settings, defaultTheme: themeFromPreset(preset, true) };
      await saveSettings(settings);
      render();
      showToast(`Default preset set to ${preset.name}`);
    });
  });

  // Search filter
  document.getElementById('site-search')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderSitesList();
  });

  // Export JSON
  document.getElementById('btn-export')?.addEventListener('click', async () => {
    const bundle = await exportAllData();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tint-themes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported Tint backup');
  });

  // Import JSON
  const fileInput = document.getElementById('import-file') as HTMLInputElement;
  document.getElementById('btn-import')?.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const { siteCount } = await importAllData(parsed);
      settings = await getSettings();
      sites = await getAllSiteThemes();
      render();
      showToast(`Imported ${siteCount} ${siteCount === 1 ? 'site' : 'sites'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import JSON');
    } finally {
      fileInput.value = '';
    }
  });

  // Reset everything
  document.getElementById('btn-reset-all')?.addEventListener('click', openResetConfirmModal);

  renderSitesList();
}

async function init(): Promise<void> {
  [settings, sites] = await Promise.all([getSettings(), getAllSiteThemes()]);
  render();
}

void init();
