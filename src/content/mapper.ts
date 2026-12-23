import type { Theme } from '../shared/types';
import {
  type OKLCH,
  type RGBA,
  blendRgba,
  clamp,
  contrastRatio,
  ensureContrast,
  hexToRgba,
  lerp,
  mixHue,
  mixRgba,
  oklchToRgb,
  parseColor,
  rgbToOklch,
  rgbaToCss,
} from './color';

export type ColorRole = 'background' | 'text' | 'border' | 'accent' | 'link' | 'icon';

export type MapOptions = {
  isLargeText?: boolean;
  isLink?: boolean;
  isInteractive?: boolean;
  effectiveBg?: RGBA;
  originalEffectiveBg?: RGBA;
};

const MAX_CACHE_SIZE = 4096;
const ACCENT_CHROMA_THRESHOLD = 0.075;

type ParsedTheme = {
  raw: Theme;
  isDark: boolean;
  background: RGBA;
  backgroundOklch: OKLCH;
  surface: RGBA;
  surfaceOklch: OKLCH;
  text: RGBA;
  textOklch: OKLCH;
  mutedText: RGBA;
  mutedTextOklch: OKLCH;
  accent: RGBA;
  accentOklch: OKLCH;
  link: RGBA;
  linkOklch: OKLCH;
  border: RGBA;
  borderOklch: OKLCH;
  minTextContrast: number;
  minLargeTextContrast: number;
};

function parseTheme(theme: Theme): ParsedTheme {
  const background = hexToRgba(theme.background);
  const surface = hexToRgba(theme.surface);
  const text = hexToRgba(theme.text);
  const mutedText = hexToRgba(theme.mutedText);
  const accent = hexToRgba(theme.accent);
  const link = hexToRgba(theme.link);
  const border = hexToRgba(theme.border);

  const backgroundOklch = rgbToOklch(background);
  const isDark = backgroundOklch.l < 0.5;
  const boost = clamp(theme.contrastBoost, 0, 1);

  return {
    raw: theme,
    isDark,
    background,
    backgroundOklch,
    surface,
    surfaceOklch: rgbToOklch(surface),
    text,
    textOklch: rgbToOklch(text),
    mutedText,
    mutedTextOklch: rgbToOklch(mutedText),
    accent,
    accentOklch: rgbToOklch(accent),
    link,
    linkOklch: rgbToOklch(link),
    border,
    borderOklch: rgbToOklch(border),
    minTextContrast: lerp(4.5, 7.2, boost),
    minLargeTextContrast: lerp(3.0, 4.8, boost),
  };
}

export class ColorMapper {
  private theme: ParsedTheme;
  private cache = new Map<string, string>();
  private rgbaCache = new Map<string, RGBA>();

  constructor(theme: Theme) {
    this.theme = parseTheme(theme);
  }

  public get isDark(): boolean {
    return this.theme.isDark;
  }

  public get rawTheme(): Theme {
    return this.theme.raw;
  }

  public get backgroundRgba(): RGBA {
    return this.theme.background;
  }

  public setTheme(theme: Theme): void {
    this.theme = parseTheme(theme);
    this.clearCache();
  }

  public clearCache(): void {
    this.cache.clear();
    this.rgbaCache.clear();
  }

  public get cacheSize(): number {
    return this.cache.size;
  }

  private setCache(key: string, value: string): void {
    if (this.cache.size >= MAX_CACHE_SIZE) {
      // Drop oldest entry (Map preserves insertion order)
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
    }
    this.cache.set(key, value);
  }

  private setRgbaCache(key: string, value: RGBA): void {
    if (this.rgbaCache.size >= MAX_CACHE_SIZE) {
      const firstKey = this.rgbaCache.keys().next().value;
      if (firstKey !== undefined) this.rgbaCache.delete(firstKey);
    }
    this.rgbaCache.set(key, value);
  }

  /**
   * Classify a parsed color into a semantic role based on property hint and chroma.
   */
  public classifyRole(
    color: RGBA,
    hint: 'background' | 'text' | 'border' | 'icon',
    isLink = false,
  ): ColorRole {
    if (hint === 'text' && isLink) return 'link';
    const oklch = rgbToOklch(color);
    if (oklch.c >= ACCENT_CHROMA_THRESHOLD && color.a > 0.08) {
      if (hint === 'background' || hint === 'text' || hint === 'icon') {
        return 'accent';
      }
    }
    return hint;
  }

  public mapColor(
    originalCss: string,
    hint: 'background' | 'text' | 'border' | 'icon',
    options: MapOptions = {},
  ): string | null {
    const mapped = this.mapColorRgba(originalCss, hint, options);
    if (!mapped) return null;
    return rgbaToCss(mapped);
  }

  public mapColorRgba(
    originalCss: string,
    hint: 'background' | 'text' | 'border' | 'icon',
    options: MapOptions = {},
  ): RGBA | null {
    const parsed = parseColor(originalCss);
    if (!parsed || parsed.a <= 0.004) return null;

    const bgForContrast = options.effectiveBg ?? this.theme.background;
    const bgKey = options.effectiveBg ? rgbaToCss(bgForContrast) : 'root';
    const flags = `${options.isLargeText ? 'L' : 'N'}${options.isLink ? 'A' : ''}${options.isInteractive ? 'I' : ''}`;
    const cacheKey = `${hint}|${originalCss}|${bgKey}|${flags}`;

    const cachedRgba = this.rgbaCache.get(cacheKey);
    if (cachedRgba) return cachedRgba;

    const role = this.classifyRole(parsed, hint, options.isLink);
    let result: RGBA;

    switch (role) {
      case 'background':
        result = this.mapBackground(parsed);
        break;
      case 'text':
        result = this.mapText(parsed, bgForContrast, Boolean(options.isLargeText));
        break;
      case 'link':
        result = this.mapLink(parsed, bgForContrast, Boolean(options.isLargeText));
        break;
      case 'accent':
        if (hint === 'background') {
          result = this.mapAccentBackground(parsed);
        } else if (hint === 'icon') {
          result = this.mapAccentForeground(parsed, bgForContrast, true);
        } else {
          result = this.mapAccentForeground(parsed, bgForContrast, Boolean(options.isLargeText));
        }
        break;
      case 'border':
        result = this.mapBorder(parsed);
        break;
      case 'icon':
        result = this.mapIcon(parsed, bgForContrast);
        break;
    }

    this.setRgbaCache(cacheKey, result);
    this.setCache(cacheKey, rgbaToCss(result));
    return result;
  }

  /**
   * Maps a background color using a luminance-preserving ramp from
   * `theme.background` to `theme.surface` (slightly extended for deep hierarchy).
   * Light backgrounds become the deepest base in dark mode, while slightly shaded
   * cards/panels step cleanly up toward `theme.surface`.
   */
  private mapBackground(color: RGBA): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);

    // Original lightness 1.0 (white) -> 0.0 (base background) in dark themes,
    // 0.0 (dark) -> 1.0 (elevated surface). Slightly compress extreme inversions
    // so even dark footers/code blocks on light sites sit harmoniously in the theme.
    const rawDepth = t.isDark ? 1 - o.l : o.l;

    // Gentle S-curve / boost so subtle light grays (#f5f5f5, #eef0f3) clearly
    // separate from pure #ffffff as distinct cards and sidebars.
    let rampPos: number;
    if (rawDepth <= 0.15) {
      rampPos = rawDepth / 0.15; // 0..1 spanning background -> surface
    } else {
      // Deeper original surfaces extend slightly past surface for clear nesting
      const extra = clamp((rawDepth - 0.15) / 0.85, 0, 1);
      rampPos = 1 + extra * 0.75;
    }

    const baseL = t.backgroundOklch.l;
    const surfL = t.surfaceOklch.l;
    // Ensure a meaningful minimum delta between background and surface
    const step = surfL - baseL;
    const minStep = t.isDark ? 0.045 : -0.035;
    const effectiveStep =
      Math.abs(step) < Math.abs(minStep) ? minStep : step;

    const targetL = t.isDark
      ? clamp(baseL + effectiveStep * Math.min(rampPos, 1.85), 0, 0.36)
      : clamp(baseL + effectiveStep * Math.min(rampPos, 1.4), 0.72, 1);

    // Subtle tint preservation when the original background had mild chroma
    const tintBlend = clamp(o.c / ACCENT_CHROMA_THRESHOLD, 0, 1) * 0.35;
    const baseC = lerp(t.backgroundOklch.c, t.surfaceOklch.c, clamp(rampPos, 0, 1));
    const targetC = clamp(lerp(baseC, o.c * 0.55, tintBlend), 0, 0.09);
    const targetH =
      tintBlend > 0.12
        ? mixHue(t.surfaceOklch.h, o.h, tintBlend)
        : t.backgroundOklch.c > 0.005
          ? mixHue(t.backgroundOklch.h, t.surfaceOklch.h, clamp(rampPos, 0, 1))
          : t.surfaceOklch.h;

    const rgb = oklchToRgb({ l: targetL, c: targetC, h: targetH });
    return { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
  }

  /**
   * Maps neutral text onto a ramp from `theme.text` (primary) to `theme.mutedText`
   * (secondary), preserving hierarchy and enforcing WCAG contrast.
   */
  private mapText(color: RGBA, bg: RGBA, isLargeText: boolean): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);

    // Map original contrast intent:
    // On a light site, dark text (L ~ 0.15) is primary (pos = 0), mid gray (L ~ 0.55) is muted (pos = 1).
    // On a dark site being re-themed to light, light text (L ~ 0.92) is primary.
    const pos = t.isDark
      ? clamp((o.l - 0.18) / 0.45, 0, 1)
      : clamp((0.88 - o.l) / 0.45, 0, 1);

    const targetL = lerp(t.textOklch.l, t.mutedTextOklch.l, pos);
    const targetC = lerp(t.textOklch.c, t.mutedTextOklch.c, pos);
    const targetH =
      t.textOklch.c < 0.005
        ? t.mutedTextOklch.h
        : mixHue(t.textOklch.h, t.mutedTextOklch.h, pos);

    const rgb = oklchToRgb({ l: targetL, c: targetC, h: targetH });
    const mapped: RGBA = { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
    const minRatio = isLargeText ? t.minLargeTextContrast : t.minTextContrast;
    return ensureContrast(mapped, bg, minRatio);
  }

  private mapLink(color: RGBA, bg: RGBA, isLargeText: boolean): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);
    const strength = clamp(t.raw.accentStrength, 0, 1);

    const hue = o.c >= 0.04 ? mixHue(o.h, t.linkOklch.h, Math.max(0.35, strength)) : t.linkOklch.h;
    const chroma = clamp(lerp(o.c, t.linkOklch.c, Math.max(0.35, strength)), 0.05, 0.22);
    const lightness = t.isDark
      ? clamp(Math.max(o.l, t.linkOklch.l), 0.64, 0.88)
      : clamp(Math.min(o.l, t.linkOklch.l), 0.3, 0.56);

    const rgb = oklchToRgb({ l: lightness, c: chroma, h: hue });
    const mapped: RGBA = { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
    const minRatio = isLargeText ? t.minLargeTextContrast : t.minTextContrast;
    return ensureContrast(mapped, bg, minRatio);
  }

  private mapAccentBackground(color: RGBA): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);
    const strength = clamp(t.raw.accentStrength, 0, 1);

    // Preserve original hue, gently pull toward theme accent by accentStrength
    const hue = mixHue(o.h, t.accentOklch.h, strength);
    const chroma = clamp(
      lerp(o.c * (t.isDark ? 0.85 : 0.92), t.accentOklch.c, strength),
      0.04,
      0.24,
    );

    // Soften overly bright/pastel backgrounds in dark mode so white/light text stays legible
    let lightness: number;
    if (t.isDark) {
      lightness = o.l > 0.7 ? clamp(lerp(0.28, 0.42, (o.l - 0.7) / 0.3), 0.22, 0.46) : clamp(lerp(o.l, t.accentOklch.l, strength * 0.45), 0.22, 0.66);
    } else {
      lightness = o.l < 0.3 ? clamp(lerp(0.35, 0.52, o.l / 0.3), 0.3, 0.6) : clamp(lerp(o.l, t.accentOklch.l, strength * 0.35), 0.36, 0.9);
    }

    // Semi-transparent accent tints (like soft pill badges) stay subtle
    const outAlpha = color.a < 0.5 ? Math.min(color.a, 0.32) : color.a;
    const rgb = oklchToRgb({ l: lightness, c: chroma, h: hue });
    return { r: rgb.r, g: rgb.g, b: rgb.b, a: outAlpha };
  }

  private mapAccentForeground(color: RGBA, bg: RGBA, isLargeText: boolean): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);
    const strength = clamp(t.raw.accentStrength, 0, 1);

    const hue = mixHue(o.h, t.accentOklch.h, strength);
    const chroma = clamp(lerp(o.c, t.accentOklch.c, strength), 0.06, 0.22);
    const lightness = t.isDark
      ? clamp(lerp(Math.max(o.l, 0.66), t.accentOklch.l, strength * 0.5), 0.62, 0.88)
      : clamp(lerp(Math.min(o.l, 0.52), t.accentOklch.l, strength * 0.5), 0.28, 0.58);

    const rgb = oklchToRgb({ l: lightness, c: chroma, h: hue });
    const mapped: RGBA = { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
    const minRatio = isLargeText ? t.minLargeTextContrast : t.minTextContrast;
    return ensureContrast(mapped, bg, minRatio);
  }

  private mapBorder(color: RGBA): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);

    // Saturated borders retain a whisper of their hue blended with theme border
    if (o.c >= ACCENT_CHROMA_THRESHOLD * 1.1 && color.a > 0.2) {
      const hue = mixHue(o.h, t.accentOklch.h, t.raw.accentStrength);
      const rgb = oklchToRgb({
        l: t.isDark ? clamp(Math.max(o.l, 0.45), 0.42, 0.68) : clamp(Math.min(o.l, 0.62), 0.35, 0.68),
        c: clamp(o.c * 0.75, 0.05, 0.16),
        h: hue,
      });
      return { r: rgb.r, g: rgb.g, b: rgb.b, a: clamp(color.a * 0.85, 0.2, 0.9) };
    }

    // Neutral borders blend between background and text at low alpha (anchored near theme.border)
    const blended = mixRgba(t.background, t.text, t.isDark ? 0.18 : 0.16);
    const baseBorder = mixRgba(t.border, blended, 0.35);
    const alpha = clamp(color.a * (t.isDark ? 0.85 : 0.9), 0.12, 0.85);
    return { r: baseBorder.r, g: baseBorder.g, b: baseBorder.b, a: alpha };
  }

  private mapIcon(color: RGBA, bg: RGBA): RGBA {
    const t = this.theme;
    const o = rgbToOklch(color);
    // Light icon fills on dark backgrounds or dark fills on light backgrounds follow text hierarchy
    const mapped = this.mapText(color, bg, true);
    if (o.l > 0.88 && !t.isDark) {
      return { r: t.surface.r, g: t.surface.g, b: t.surface.b, a: color.a };
    }
    return mapped;
  }

  /**
   * Remap color tokens inside a `box-shadow` declaration while preserving offsets/blur/spread.
   */
  public mapBoxShadow(shadowCss: string): string | null {
    if (!shadowCss || shadowCss === 'none') return null;
    if (!this.theme.isDark) return null; // Keep natural shadows in light themes

    let changed = false;
    const colorPattern = /(rgba?\([^)]+\)|hsla?\([^)]+\)|#[0-9a-fA-F]{3,8}|oklch\([^)]+\)|oklab\([^)]+\))/g;
    const mapped = shadowCss.replace(colorPattern, (match) => {
      const parsed = parseColor(match);
      if (!parsed || parsed.a <= 0.004) return match;
      changed = true;
      const o = rgbToOklch(parsed);
      // Light glows (like white inset borders) become subtle dark/surface tints
      if (o.l > 0.7) {
        return rgbaToCss({ r: this.theme.border.r, g: this.theme.border.g, b: this.theme.border.b, a: Math.min(parsed.a, 0.45) });
      }
      // Deepen shadow opacity slightly for dark canvas depth
      return rgbaToCss({ r: 0, g: 0, b: 0, a: clamp(parsed.a * 1.45, 0.18, 0.68) });
    });
    return changed ? mapped : null;
  }

  /**
   * Compute the contrast ratio of a theme's primary text vs background pair.
   */
  public getPrimaryContrastRatio(): number {
    return contrastRatio(this.theme.text, this.theme.background);
  }

  /**
   * Utility for blending a semi-transparent background over an ancestor background
   * so contrast checks always measure the real rendered surface.
   */
  public compositeOver(fg: RGBA, ancestorBg: RGBA): RGBA {
    return blendRgba(fg, ancestorBg);
  }
}
