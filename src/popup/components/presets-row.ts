import { PRESETS } from '../../shared/presets';
import type { ThemePreset } from '../../shared/types';

export function renderPresetsRow(
  container: HTMLElement,
  activePresetId: string | undefined,
  onSelect: (preset: ThemePreset) => void,
): void {
  container.innerHTML = '';

  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-card';
    if (preset.id === activePresetId) {
      btn.classList.add('active');
    }
    btn.dataset.preset = preset.id;
    btn.setAttribute('aria-label', `Apply ${preset.name} preset`);
    btn.setAttribute('aria-pressed', String(preset.id === activePresetId));

    const { background, surface, text, mutedText, accent } = preset.colors;
    btn.innerHTML = `
      <div class="preset-preview" style="background:${background};border-color:${preset.colors.border};">
        <div class="pp-surface" style="background:${surface};">
          <span class="pp-line-main" style="background:${text};"></span>
          <span class="pp-line-muted" style="background:${mutedText};"></span>
        </div>
        <div class="pp-row">
          <span class="pp-dot" style="background:${accent};"></span>
          <span class="pp-pill" style="background:${preset.colors.link};"></span>
        </div>
      </div>
      <span class="preset-name">${preset.name}</span>
    `;

    btn.addEventListener('click', () => onSelect(preset));
    container.appendChild(btn);
  }

  // Allow mouse-wheel vertical scroll over the theme strip to scroll horizontally
  if (!container.dataset.wheelBound) {
    container.dataset.wheelBound = 'true';
    container.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && container.scrollWidth > container.clientWidth) {
          e.preventDefault();
          container.scrollLeft += e.deltaY;
        }
      },
      { passive: false },
    );
  }
}

export function updateActivePresetCard(
  container: HTMLElement,
  activePresetId: string | undefined,
): void {
  const cards = container.querySelectorAll<HTMLButtonElement>('.preset-card');
  cards.forEach((card) => {
    const isActive = card.dataset.preset === activePresetId;
    card.classList.toggle('active', isActive);
    card.setAttribute('aria-pressed', String(isActive));
  });
}
