export type RGBA = {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
};

export type OKLCH = {
  l: number; // 0..1
  c: number; // ~0..0.4
  h: number; // 0..360
};

export type HSL = {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
};

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  aqua: [0, 255, 255],
  magenta: [255, 0, 255],
  fuchsia: [255, 0, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  maroon: [128, 0, 0],
  olive: [128, 128, 0],
  lime: [0, 255, 0],
  purple: [128, 0, 128],
  teal: [0, 128, 128],
  navy: [0, 0, 128],
  orange: [255, 165, 0],
  pink: [255, 192, 203],
  brown: [165, 42, 42],
  gold: [255, 215, 0],
  indigo: [75, 0, 130],
  violet: [238, 130, 238],
  coral: [255, 127, 80],
  salmon: [250, 128, 114],
  crimson: [220, 20, 60],
  royalblue: [65, 105, 225],
  dodgerblue: [30, 144, 255],
  slategray: [112, 128, 144],
  slategrey: [112, 128, 144],
  lightgray: [211, 211, 211],
  lightgrey: [211, 211, 211],
  darkgray: [169, 169, 169],
  darkgrey: [169, 169, 169],
  whitesmoke: [245, 245, 245],
  ivory: [255, 255, 240],
  beige: [245, 245, 220],
};

function parseAlpha(raw?: string): number {
  if (!raw) return 1;
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    return clamp(parseFloat(trimmed) / 100, 0, 1);
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) ? clamp(num, 0, 1) : 1;
}

function parseRgbChannel(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    return clamp(Math.round((parseFloat(trimmed) / 100) * 255), 0, 255);
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) ? clamp(Math.round(num), 0, 255) : 0;
}

function parseAngle(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  const num = parseFloat(trimmed);
  if (!Number.isFinite(num)) return 0;
  let deg = num;
  if (trimmed.endsWith('rad')) deg = (num * 180) / Math.PI;
  else if (trimmed.endsWith('grad')) deg = num * 0.9;
  else if (trimmed.endsWith('turn')) deg = num * 360;
  return ((deg % 360) + 360) % 360;
}

export function parseColor(input: string): RGBA | null {
  if (!input) return null;
  const str = input.trim().toLowerCase();
  if (!str || str === 'none' || str === 'inherit' || str === 'initial' || str === 'unset' || str === 'currentcolor') {
    return null;
  }
  if (str === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  // Named colors
  const named = NAMED_COLORS[str];
  if (named) {
    return { r: named[0], g: named[1], b: named[2], a: 1 };
  }

  // Hex
  if (str.startsWith('#')) {
    const hex = str.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 4) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: parseInt(hex[3] + hex[3], 16) / 255,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
    if (hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: parseInt(hex.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }

  // rgb() / rgba()
  const rgbMatch = str.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const body = rgbMatch[1].trim();
    const slashSplit = body.split('/');
    const channelsPart = slashSplit[0].trim();
    const parts = channelsPart.includes(',')
      ? channelsPart.split(',').map((s) => s.trim())
      : channelsPart.split(/\s+/).map((s) => s.trim());
    if (parts.length < 3) return null;
    const alphaRaw = slashSplit[1] ?? parts[3];
    return {
      r: parseRgbChannel(parts[0]),
      g: parseRgbChannel(parts[1]),
      b: parseRgbChannel(parts[2]),
      a: parseAlpha(alphaRaw),
    };
  }

  // hsl() / hsla()
  const hslMatch = str.match(/^hsla?\(([^)]+)\)$/);
  if (hslMatch) {
    const body = hslMatch[1].trim();
    const slashSplit = body.split('/');
    const channelsPart = slashSplit[0].trim();
    const parts = channelsPart.includes(',')
      ? channelsPart.split(',').map((s) => s.trim())
      : channelsPart.split(/\s+/).map((s) => s.trim());
    if (parts.length < 3) return null;
    const h = parseAngle(parts[0]);
    const s = clamp(parseFloat(parts[1]) / 100, 0, 1);
    const l = clamp(parseFloat(parts[2]) / 100, 0, 1);
    const a = parseAlpha(slashSplit[1] ?? parts[3]);
    const rgb = hslToRgb({ h, s, l });
    return { ...rgb, a };
  }

  // color(srgb r g b / a)
  const srgbMatch = str.match(/^color\(\s*srgb\s+([^)]+)\)$/);
  if (srgbMatch) {
    const body = srgbMatch[1].trim();
    const slashSplit = body.split('/');
    const parts = slashSplit[0].trim().split(/\s+/);
    if (parts.length < 3) return null;
    const to255 = (val: string) =>
      val.endsWith('%')
        ? clamp(Math.round((parseFloat(val) / 100) * 255), 0, 255)
        : clamp(Math.round(parseFloat(val) * 255), 0, 255);
    return {
      r: to255(parts[0]),
      g: to255(parts[1]),
      b: to255(parts[2]),
      a: parseAlpha(slashSplit[1]),
    };
  }

  // oklch(l c h / a)
  const oklchMatch = str.match(/^oklch\(([^)]+)\)$/);
  if (oklchMatch) {
    const body = oklchMatch[1].trim();
    const slashSplit = body.split('/');
    const parts = slashSplit[0].trim().split(/\s+/);
    if (parts.length < 3) return null;
    const l = parts[0].endsWith('%') ? parseFloat(parts[0]) / 100 : parseFloat(parts[0]);
    const c = parts[1].endsWith('%') ? (parseFloat(parts[1]) / 100) * 0.4 : parseFloat(parts[1]);
    const h = parts[2] === 'none' ? 0 : parseAngle(parts[2]);
    const a = parseAlpha(slashSplit[1]);
    if (!Number.isFinite(l) || !Number.isFinite(c)) return null;
    const rgb = oklchToRgb({ l: clamp(l, 0, 1), c: Math.max(0, c), h });
    return { ...rgb, a };
  }

  // oklab(l a b / alpha)
  const oklabMatch = str.match(/^oklab\(([^)]+)\)$/);
  if (oklabMatch) {
    const body = oklabMatch[1].trim();
    const slashSplit = body.split('/');
    const parts = slashSplit[0].trim().split(/\s+/);
    if (parts.length < 3) return null;
    const l = parts[0].endsWith('%') ? parseFloat(parts[0]) / 100 : parseFloat(parts[0]);
    const oa = parts[1].endsWith('%') ? (parseFloat(parts[1]) / 100) * 0.4 : parseFloat(parts[1]);
    const ob = parts[2].endsWith('%') ? (parseFloat(parts[2]) / 100) * 0.4 : parseFloat(parts[2]);
    const alpha = parseAlpha(slashSplit[1]);
    if (!Number.isFinite(l) || !Number.isFinite(oa) || !Number.isFinite(ob)) return null;
    const c = Math.hypot(oa, ob);
    const h = ((Math.atan2(ob, oa) * 180) / Math.PI + 360) % 360;
    const rgb = oklchToRgb({ l: clamp(l, 0, 1), c, h });
    return { ...rgb, a: alpha };
  }

  return null;
}

export function hexToRgba(hex: string): RGBA {
  const parsed = parseColor(hex);
  if (!parsed) return { r: 0, g: 0, b: 0, a: 1 };
  return parsed;
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function rgbaToCss(color: RGBA): string {
  const r = clamp(Math.round(color.r), 0, 255);
  const g = clamp(Math.round(color.g), 0, 255);
  const b = clamp(Math.round(color.b), 0, 255);
  const a = clamp(color.a, 0, 1);
  if (a >= 0.995) {
    return rgbToHex(r, g, b);
  }
  const alphaRounded = Math.round(a * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${alphaRounded})`;
}

export function blendRgba(fg: RGBA, bg: RGBA): RGBA {
  const sa = clamp(fg.a, 0, 1);
  const da = clamp(bg.a, 0, 1);
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (fg.r * sa + bg.r * da * (1 - sa)) / outA,
    g: (fg.g * sa + bg.g * da * (1 - sa)) / outA,
    b: (fg.b * sa + bg.b * da * (1 - sa)) / outA,
    a: outA,
  };
}

export function mixRgba(a: RGBA, b: RGBA, t: number): RGBA {
  const f = clamp(t, 0, 1);
  return {
    r: lerp(a.r, b.r, f),
    g: lerp(a.g, b.g, f),
    b: lerp(a.b, b.b, f),
    a: lerp(a.a, b.a, f),
  };
}

// sRGB <-> Linear sRGB
function srgbToLinear(c: number): number {
  const v = clamp(c, 0, 1);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const v = clamp(c, 0, 1);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

// Linear sRGB <-> Oklab (Björn Ottosson's reference matrices)
function linearRgbToOklab(lr: number, lg: number, lb: number): [number, number, number] {
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function oklabToLinearRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function isInLinearGamut(lr: number, lg: number, lb: number): boolean {
  const eps = -0.0005;
  const hi = 1.0005;
  return lr >= eps && lr <= hi && lg >= eps && lg <= hi && lb >= eps && lb <= hi;
}

export function rgbToOklch(color: Pick<RGBA, 'r' | 'g' | 'b'>): OKLCH {
  const lr = srgbToLinear(color.r / 255);
  const lg = srgbToLinear(color.g / 255);
  const lb = srgbToLinear(color.b / 255);
  const [l, a, b] = linearRgbToOklab(lr, lg, lb);
  const c = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  if (c < 0.0001) h = 0;
  return { l: clamp(l, 0, 1), c, h };
}

export function oklchToRgb(color: OKLCH): { r: number; g: number; b: number } {
  const l = clamp(color.l, 0, 1);
  if (l <= 0.0001) return { r: 0, g: 0, b: 0 };
  if (l >= 0.9999) return { r: 255, g: 255, b: 255 };

  const rad = (color.h * Math.PI) / 180;
  const cosH = Math.cos(rad);
  const sinH = Math.sin(rad);

  let c = Math.max(0, color.c);
  let [lr, lg, lb] = oklabToLinearRgb(l, c * cosH, c * sinH);

  // Gamut-map by binary searching chroma down toward the sRGB gamut boundary
  if (!isInLinearGamut(lr, lg, lb)) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const test = oklabToLinearRgb(l, mid * cosH, mid * sinH);
      if (isInLinearGamut(test[0], test[1], test[2])) {
        lo = mid;
        lr = test[0];
        lg = test[1];
        lb = test[2];
      } else {
        hi = mid;
      }
    }
    if (lo === 0) {
      [lr, lg, lb] = oklabToLinearRgb(l, 0, 0);
    }
  }

  return {
    r: clamp(Math.round(linearToSrgb(lr) * 255), 0, 255),
    g: clamp(Math.round(linearToSrgb(lg) * 255), 0, 255),
    b: clamp(Math.round(linearToSrgb(lb) * 255), 0, 255),
  };
}

export function oklchToHex(color: OKLCH): string {
  const { r, g, b } = oklchToRgb(color);
  return rgbToHex(r, g, b);
}

export function mixHue(h1: number, h2: number, t: number): number {
  let diff = ((h2 - h1 + 540) % 360) - 180;
  return (h1 + diff * clamp(t, 0, 1) + 360) % 360;
}

export function rgbToHsl(color: Pick<RGBA, 'r' | 'g' | 'b'>): HSL {
  const r = clamp(color.r / 255, 0, 1);
  const g = clamp(color.g / 255, 0, 1);
  const b = clamp(color.b / 255, 0, 1);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) * 0.5;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: h * 360, s, l };
}

export function hslToRgb(hsl: HSL): { r: number; g: number; b: number } {
  const h = (((hsl.h % 360) + 360) % 360) / 360;
  const s = clamp(hsl.s, 0, 1);
  const l = clamp(hsl.l, 0, 1);
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: clamp(Math.round(hue2rgb(h + 1 / 3) * 255), 0, 255),
    g: clamp(Math.round(hue2rgb(h) * 255), 0, 255),
    b: clamp(Math.round(hue2rgb(h - 1 / 3) * 255), 0, 255),
  };
}

export function hslToHex(hsl: HSL): string {
  const { r, g, b } = hslToRgb(hsl);
  return rgbToHex(r, g, b);
}

// WCAG 2.1 relative luminance & contrast ratio
export function relativeLuminance(color: Pick<RGBA, 'r' | 'g' | 'b'>): number {
  const r = srgbToLinear(color.r / 255);
  const g = srgbToLinear(color.g / 255);
  const b = srgbToLinear(color.b / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(
  fg: Pick<RGBA, 'r' | 'g' | 'b'>,
  bg: Pick<RGBA, 'r' | 'g' | 'b'>,
): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isDarkColor(color: Pick<RGBA, 'r' | 'g' | 'b'>): boolean {
  return rgbToOklch(color).l < 0.5;
}

/**
 * Ensures `fg` meets at least `minRatio` WCAG contrast against `bg` by nudging
 * OKLCH lightness away from `bg` (lighter on dark backgrounds, darker on light ones).
 */
export function ensureContrast(
  fg: RGBA,
  bg: RGBA,
  minRatio: number,
): RGBA {
  const effectiveFg = fg.a < 0.995 ? blendRgba(fg, bg) : fg;
  if (contrastRatio(effectiveFg, bg) >= minRatio) {
    return fg;
  }

  const fgOklch = rgbToOklch(effectiveFg);
  const bgLum = relativeLuminance(bg);
  const goLighter = bgLum < 0.45;

  const targetL = goLighter ? 1 : 0;
  const fallbackRgb = goLighter ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };

  // Check if even pure white/black in this direction passes; otherwise pick whichever extremo wins
  const chosenLighter =
    contrastRatio(fallbackRgb, bg) >= minRatio ||
    contrastRatio(fallbackRgb, bg) >=
      contrastRatio(goLighter ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 }, bg)
      ? goLighter
      : !goLighter;

  const dirTarget = chosenLighter ? 1 : 0;
  let lo = fgOklch.l;
  let hi = dirTarget;
  let best = oklchToRgb({ l: dirTarget, c: fgOklch.c * 0.6, h: fgOklch.h });

  // Slightly reduce chroma only near the poles so colors stay natural and readable
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    const distToPole = chosenLighter ? 1 - mid : mid;
    const cScale = distToPole < 0.2 ? Math.max(0.25, distToPole / 0.2) : 1;
    const candidate = oklchToRgb({ l: mid, c: fgOklch.c * cScale, h: fgOklch.h });
    if (contrastRatio(candidate, bg) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }

  // Final safety net if chroma reduction caused a slight drop
  if (contrastRatio(best, bg) < minRatio) {
    const extreme = targetL === 1 && chosenLighter ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    if (contrastRatio(extreme, bg) > contrastRatio(best, bg)) {
      best = extreme;
    }
  }

  return { r: best.r, g: best.g, b: best.b, a: fg.a };
}

/**
 * Sample a lightness ramp between two theme endpoints (e.g. background -> surface).
 * `t` is clamped to [0, 1].
 */
export function rampColor(startHex: string, endHex: string, t: number): RGBA {
  const s = rgbToOklch(hexToRgba(startHex));
  const e = rgbToOklch(hexToRgba(endHex));
  const f = clamp(t, 0, 1);
  const c = lerp(s.c, e.c, f);
  const h = s.c < 0.01 ? e.h : e.c < 0.01 ? s.h : mixHue(s.h, e.h, f);
  const rgb = oklchToRgb({ l: lerp(s.l, e.l, f), c, h });
  return { ...rgb, a: 1 };
}
