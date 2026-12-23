import { describe, expect, it } from 'vitest';
import {
  blendRgba,
  contrastRatio,
  ensureContrast,
  hexToRgba,
  hslToHex,
  oklchToRgb,
  parseColor,
  rgbToHex,
  rgbToHsl,
  rgbToOklch,
  rgbaToCss,
} from '../src/content/color';

describe('color parsing', () => {
  it('parses hex formats (#rgb, #rgba, #rrggbb, #rrggbbaa)', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#1a2b3c')).toEqual({ r: 0x1a, g: 0x2b, b: 0x3c, a: 1 });
    expect(parseColor('#0000')?.a).toBeCloseTo(0, 3);
    expect(parseColor('#ff000080')?.a).toBeCloseTo(128 / 255, 3);
  });

  it('parses rgb/rgba legacy and modern syntax', () => {
    expect(parseColor('rgb(17, 19, 24)')).toEqual({ r: 17, g: 19, b: 24, a: 1 });
    expect(parseColor('rgba(255, 128, 0, 0.5)')).toEqual({ r: 255, g: 128, b: 0, a: 0.5 });
    expect(parseColor('rgb(100% 0% 50% / 25%)')).toEqual({ r: 255, g: 0, b: 128, a: 0.25 });
  });

  it('parses hsl/hsla and named colors', () => {
    const red = parseColor('hsl(0, 100%, 50%)');
    expect(red).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColor('white')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('none')).toBeNull();
  });

  it('parses oklch and oklab syntax', () => {
    const c = parseColor('oklch(0.7 0.15 250 / 0.8)');
    expect(c).not.toBeNull();
    expect(c?.a).toBeCloseTo(0.8, 3);
    const lab = parseColor('oklab(0.5 0.1 -0.1)');
    expect(lab).not.toBeNull();
    expect(lab?.a).toBe(1);
  });
});

describe('OKLCH round-trip conversion', () => {
  const samples = [
    '#000000',
    '#ffffff',
    '#111318',
    '#7aa2f7',
    '#f4ecd8',
    '#4ade80',
    '#ef4444',
    '#268bd2',
  ];

  for (const hex of samples) {
    it(`round-trips ${hex} within ±2 per channel`, () => {
      const orig = hexToRgba(hex);
      const oklch = rgbToOklch(orig);
      const back = oklchToRgb(oklch);
      expect(Math.abs(back.r - orig.r)).toBeLessThanOrEqual(2);
      expect(Math.abs(back.g - orig.g)).toBeLessThanOrEqual(2);
      expect(Math.abs(back.b - orig.b)).toBeLessThanOrEqual(2);
    });
  }

  it('formats RGBA back to hex or rgba()', () => {
    expect(rgbaToCss({ r: 17, g: 19, b: 24, a: 1 })).toBe('#111318');
    expect(rgbaToCss({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('rgba(255, 0, 0, 0.5)');
  });
});

describe('HSL conversion', () => {
  it('round-trips colors through HSL', () => {
    const orig = hexToRgba('#7aa2f7');
    const hsl = rgbToHsl(orig);
    const backHex = hslToHex(hsl);
    const back = hexToRgba(backHex);
    expect(Math.abs(back.r - orig.r)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.g - orig.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.b - orig.b)).toBeLessThanOrEqual(2);
    expect(rgbToHex(orig.r, orig.g, orig.b)).toBe('#7aa2f7');
  });
});

describe('WCAG contrast and contrast guard', () => {
  it('computes known reference contrast ratios', () => {
    expect(contrastRatio(hexToRgba('#000000'), hexToRgba('#ffffff'))).toBeCloseTo(21, 1);
    expect(contrastRatio(hexToRgba('#ffffff'), hexToRgba('#ffffff'))).toBeCloseTo(1, 2);
  });

  it('nudges low-contrast dark text on dark background to pass 4.5:1', () => {
    const bg = hexToRgba('#111318');
    const badText = hexToRgba('#2d3340');
    expect(contrastRatio(badText, bg)).toBeLessThan(4.5);
    const fixed = ensureContrast(badText, bg, 4.5);
    expect(contrastRatio(fixed, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('nudges low-contrast light text on light background to pass 4.5:1', () => {
    const bg = hexToRgba('#faf9f6');
    const badText = hexToRgba('#d8d8d8');
    expect(contrastRatio(badText, bg)).toBeLessThan(4.5);
    const fixed = ensureContrast(badText, bg, 4.5);
    expect(contrastRatio(fixed, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('composites alpha properly via blendRgba', () => {
    const out = blendRgba({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 1 });
    expect(out.r).toBeCloseTo(127.5, 1);
    expect(out.a).toBeCloseTo(1, 3);
  });
});
