import { clamp, hexToRgba, hslToHex, rgbToHsl } from '../../content/color';
import { ICONS } from './icons';

export type ColorPickerOptions = {
  label: string;
  initialHex: string;
  swatches: readonly string[];
  anchor: HTMLElement;
  onChange: (hex: string) => void;
  onClose?: () => void;
};

let activeCleanup: (() => void) | null = null;

export function closeActiveColorPicker(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

/**
 * Custom accessible popover color picker with:
 * - 2D HSL saturation/lightness plane
 * - Hue slider
 * - Validated hex input
 * - Suggested swatches per role
 */
export function openColorPicker(opts: ColorPickerOptions): void {
  closeActiveColorPicker();

  let hsl = rgbToHsl(hexToRgba(opts.initialHex));
  let currentHex = opts.initialHex.toLowerCase();

  const backdrop = document.createElement('div');
  backdrop.className = 'popover-backdrop';

  const popover = document.createElement('div');
  popover.className = 'color-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', `${opts.label} color picker`);

  popover.innerHTML = `
    <div class="cp-header">
      <span class="cp-title">${opts.label}</span>
      <button type="button" class="icon-btn cp-close" aria-label="Close color picker">${ICONS.close}</button>
    </div>
    <div class="cp-area" tabindex="0" role="slider" aria-label="Saturation and lightness">
      <div class="cp-area-white"></div>
      <div class="cp-area-black"></div>
      <div class="cp-thumb"></div>
    </div>
    <div class="cp-hue-wrap">
      <input type="range" class="cp-hue" min="0" max="360" step="1" aria-label="Hue" />
    </div>
    <div class="cp-input-row">
      <span class="cp-preview"></span>
      <input type="text" class="cp-hex" maxlength="7" spellcheck="false" aria-label="Hex color code" />
    </div>
    <div class="cp-swatches" role="group" aria-label="Suggested ${opts.label} colors"></div>
  `;

  backdrop.appendChild(popover);
  document.body.appendChild(backdrop);

  const area = popover.querySelector('.cp-area') as HTMLDivElement;
  const thumb = popover.querySelector('.cp-thumb') as HTMLDivElement;
  const hueInput = popover.querySelector('.cp-hue') as HTMLInputElement;
  const preview = popover.querySelector('.cp-preview') as HTMLSpanElement;
  const hexInput = popover.querySelector('.cp-hex') as HTMLInputElement;
  const swatchesWrap = popover.querySelector('.cp-swatches') as HTMLDivElement;
  const closeBtn = popover.querySelector('.cp-close') as HTMLButtonElement;

  // Map 2D plane coordinates (x = saturation-like 0..1, y = lightness 0..1 top=light, bottom=dark)
  // Using intuitive HSL mapping: right = more saturated, top = lighter, bottom = darker
  const syncUi = (updateHexInput = true) => {
    const hueColor = `hsl(${Math.round(hsl.h)}, 100%, 50%)`;
    area.style.background = `linear-gradient(to bottom, #ffffff 0%, ${hueColor} 50%, #000000 100%)`;
    // Smooth overlay to fade saturation to neutral gray on the left edge
    const xPct = clamp(hsl.s * 100, 0, 100);
    const yPct = clamp((1 - hsl.l) * 100, 0, 100);
    thumb.style.left = `${xPct}%`;
    thumb.style.top = `${yPct}%`;
    thumb.style.background = currentHex;
    hueInput.value = String(Math.round(hsl.h));
    preview.style.background = currentHex;
    if (updateHexInput) {
      hexInput.value = currentHex;
      hexInput.classList.remove('invalid');
    }

    const swatchBtns = swatchesWrap.querySelectorAll('.cp-swatch');
    swatchBtns.forEach((btn) => {
      const hex = (btn as HTMLButtonElement).dataset.hex;
      btn.classList.toggle('active', hex === currentHex);
    });
  };

  // Update overlays properly: neutral gray left -> hue right, combined with white top / black bottom
  const whiteOverlay = popover.querySelector('.cp-area-white') as HTMLDivElement;
  const blackOverlay = popover.querySelector('.cp-area-black') as HTMLDivElement;
  whiteOverlay.style.background =
    'linear-gradient(to right, rgba(128,128,128,1), rgba(128,128,128,0))';
  blackOverlay.style.background =
    'linear-gradient(to bottom, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.98) 100%)';

  const emit = (hex: string, updateInput = true) => {
    currentHex = hex.toLowerCase();
    syncUi(updateInput);
    opts.onChange(currentHex);
  };

  // Build swatches
  for (const sw of opts.swatches) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cp-swatch';
    btn.dataset.hex = sw.toLowerCase();
    btn.style.background = sw;
    btn.title = sw.toUpperCase();
    btn.setAttribute('aria-label', `${opts.label} ${sw}`);
    btn.addEventListener('click', () => {
      hsl = rgbToHsl(hexToRgba(sw));
      emit(sw);
    });
    swatchesWrap.appendChild(btn);
  }

  // Position popover neatly near anchor inside viewport
  const rect = opts.anchor.getBoundingClientRect();
  const popW = 248;
  const popH = 266;
  let left = rect.right - popW;
  let top = rect.bottom + 8;
  if (left < 10) left = 10;
  if (left + popW > window.innerWidth - 10) left = window.innerWidth - popW - 10;
  if (top + popH > window.innerHeight - 10) {
    top = Math.max(10, rect.top - popH - 8);
  }
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;

  // Drag handler on 2D HSL area
  const updateFromPointer = (clientX: number, clientY: number) => {
    const r = area.getBoundingClientRect();
    const x = clamp((clientX - r.left) / r.width, 0, 1);
    const y = clamp((clientY - r.top) / r.height, 0, 1);
    hsl = { h: hsl.h, s: x, l: 1 - y };
    emit(hslToHex(hsl));
  };

  let dragging = false;
  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    area.setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX, e.clientY);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    updateFromPointer(e.clientX, e.clientY);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      area.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  area.addEventListener('pointerdown', onPointerDown);
  area.addEventListener('pointermove', onPointerMove);
  area.addEventListener('pointerup', onPointerUp);
  area.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.08 : 0.02;
    let handled = true;
    if (e.key === 'ArrowRight') hsl.s = clamp(hsl.s + step, 0, 1);
    else if (e.key === 'ArrowLeft') hsl.s = clamp(hsl.s - step, 0, 1);
    else if (e.key === 'ArrowUp') hsl.l = clamp(hsl.l + step, 0, 1);
    else if (e.key === 'ArrowDown') hsl.l = clamp(hsl.l - step, 0, 1);
    else handled = false;
    if (handled) {
      e.preventDefault();
      emit(hslToHex(hsl));
    }
  });

  hueInput.addEventListener('input', () => {
    hsl = { ...hsl, h: parseFloat(hueInput.value) || 0 };
    emit(hslToHex(hsl));
  });

  hexInput.addEventListener('input', () => {
    const val = hexInput.value.trim();
    const normalized = val.startsWith('#') ? val : `#${val}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
      hexInput.classList.remove('invalid');
      hsl = rgbToHsl(hexToRgba(normalized));
      emit(normalized, false);
    } else {
      hexInput.classList.add('invalid');
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeActiveColorPicker();
    }
  };

  const cleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    opts.onClose?.();
  };

  activeCleanup = cleanup;
  document.addEventListener('keydown', onKeyDown);
  closeBtn.addEventListener('click', () => closeActiveColorPicker());
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeActiveColorPicker();
  });

  syncUi();
  hexInput.focus({ preventScroll: true });
}
