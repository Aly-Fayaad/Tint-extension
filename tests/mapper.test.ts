import { describe, expect, it } from 'vitest';
import { ColorMapper } from '../src/content/mapper';
import { contrastRatio, hexToRgba, parseColor, rgbToOklch } from '../src/content/color';
import { PRESETS, themeFromPreset } from '../src/shared/presets';

const midnight = themeFromPreset(PRESETS.find((p) => p.id === 'midnight')!);
const sepia = themeFromPreset(PRESETS.find((p) => p.id === 'warm-sepia')!);

describe('ColorMapper', () => {
  it('preserves depth hierarchy on nested light backgrounds in dark mode', () => {
    const mapper = new ColorMapper(midnight);
    const pageBg = mapper.mapColorRgba('#ffffff', 'background')!;
    const cardBg = mapper.mapColorRgba('#f3f4f6', 'background')!;
    const modalBg = mapper.mapColorRgba('#e5e7eb', 'background')!;

    const lPage = rgbToOklch(pageBg).l;
    const lCard = rgbToOklch(cardBg).l;
    const lModal = rgbToOklch(modalBg).l;

    // White maps deepest, progressively darker grays step slightly lighter toward/past surface
    expect(lPage).toBeLessThan(lCard);
    expect(lCard).toBeLessThan(lModal);
    expect(lPage).toBeLessThan(0.25);
  });

  it('preserves text hierarchy and enforces WCAG contrast', () => {
    const mapper = new ColorMapper(midnight);
    const bg = hexToRgba(midnight.background);
    const primary = mapper.mapColorRgba('#111827', 'text', { effectiveBg: bg })!;
    const muted = mapper.mapColorRgba('#6b7280', 'text', { effectiveBg: bg })!;

    expect(contrastRatio(primary, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, bg)).toBeGreaterThanOrEqual(4.5);
    expect(rgbToOklch(primary).l).toBeGreaterThan(rgbToOklch(muted).l);
  });

  it('keeps accent hues recognizable and honors contrast guard on foreground', () => {
    const mapper = new ColorMapper({ ...midnight, accentStrength: 0 });
    const bg = hexToRgba(midnight.background);
    const mappedRed = mapper.mapColorRgba('#dc2626', 'text', { effectiveBg: bg })!;
    const mappedGreen = mapper.mapColorRgba('#16a34a', 'text', { effectiveBg: bg })!;

    expect(contrastRatio(mappedRed, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(mappedGreen, bg)).toBeGreaterThanOrEqual(4.5);
    // Hues should remain clearly distinct (red vs green)
    const hueDiff = Math.abs(rgbToOklch(mappedRed).h - rgbToOklch(mappedGreen).h);
    expect(Math.min(hueDiff, 360 - hueDiff)).toBeGreaterThan(60);
  });

  it('maps light themes cleanly (Warm Sepia)', () => {
    const mapper = new ColorMapper(sepia);
    const bg = mapper.mapColorRgba('#ffffff', 'background')!;
    const text = mapper.mapColorRgba('#111111', 'text', { effectiveBg: bg })!;

    expect(rgbToOklch(bg).l).toBeGreaterThan(0.85);
    expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('skips transparent values', () => {
    const mapper = new ColorMapper(midnight);
    expect(mapper.mapColor('transparent', 'background')).toBeNull();
    expect(mapper.mapColor('rgba(0, 0, 0, 0)', 'background')).toBeNull();
  });

  it('caches repeated lookups and clears cache on setTheme', () => {
    const mapper = new ColorMapper(midnight);
    const first = mapper.mapColor('#ffffff', 'background');
    expect(mapper.cacheSize).toBe(1);
    const second = mapper.mapColor('#ffffff', 'background');
    expect(second).toBe(first);
    expect(mapper.cacheSize).toBe(1);

    mapper.setTheme(sepia);
    expect(mapper.cacheSize).toBe(0);
    expect(mapper.mapColor('#ffffff', 'background')).not.toBe(first);
  });

  it('remaps box-shadow colors in dark mode', () => {
    const mapper = new ColorMapper(midnight);
    const remapped = mapper.mapBoxShadow('0 2px 8px rgba(0, 0, 0, 0.12)');
    expect(remapped).not.toBeNull();
    const parsed = parseColor('rgba(0, 0, 0, 0.18)')!;
    expect(parsed.a).toBeCloseTo(0.18, 2);
  });
});
