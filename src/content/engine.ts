import type { Theme } from '../shared/types';
import { type RGBA, clamp, parseColor, rgbToOklch, rgbaToCss } from './color';
import { ColorMapper } from './mapper';
import { TintObserver } from './observer';
import { removeEarlyStyle } from './early.css';

export const MAIN_STYLE_ID = 'tint-style';

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'HEAD',
  'TITLE',
  'NOSCRIPT',
  'TEMPLATE',
  'BR',
  'WBR',
  'PARAM',
  'SOURCE',
  'TRACK',
]);

const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE']);

const SVG_CONTAINER_TAGS = new Set(['SVG', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYGON', 'POLYLINE', 'ELLIPSE', 'G']);

const TINT_ATTRS = [
  'data-tint-bg',
  'data-tint-fg',
  'data-tint-bd',
  'data-tint-ol',
  'data-tint-fill',
  'data-tint-stroke',
  'data-tint-td',
  'data-tint-caret',
  'data-tint-sh',
  'data-tint-bdt',
  'data-tint-bdr',
  'data-tint-bdb',
  'data-tint-bdl',
] as const;

type TintAttr = (typeof TINT_ATTRS)[number];

type RuleBucket = {
  attr: TintAttr;
  prop: string;
  valueToId: Map<string, number>;
  nextId: number;
};

type ElementReadSnapshot = {
  el: Element;
  root: Document | ShadowRoot;
  tag: string;
  isSvg: boolean;
  isMedia: boolean;
  isLink: boolean;
  hasBgImage: boolean;
  isLargeText: boolean;
  bgRaw: string;
  fgRaw: string;
  bdTopRaw: string;
  bdRightRaw: string;
  bdBottomRaw: string;
  bdLeftRaw: string;
  bdTopWidth: string;
  bdRightWidth: string;
  bdBottomWidth: string;
  bdLeftWidth: string;
  outlineRaw: string;
  outlineWidth: string;
  textDecoRaw: string;
  caretRaw: string;
  shadowRaw: string;
  fillRaw: string;
  strokeRaw: string;
  bgParsed: RGBA | null;
};

type StyleWriteOp = {
  el: Element;
  attrs: Array<[TintAttr, string]>;
  clearAttrs: TintAttr[];
};

const ROOT_CSS_VAR_HINTS: Array<{ pattern: RegExp; role: 'background' | 'surface' | 'text' | 'mutedText' | 'border' | 'accent' | 'link' }> = [
  { pattern: /^--(?:bg|background|canvas|page-bg|body-bg|color-bg|color-background)$/i, role: 'background' },
  { pattern: /^--(?:surface|card|card-bg|panel|panel-bg|elevated|bg-secondary|bg-subtle|color-surface)$/i, role: 'surface' },
  { pattern: /^--(?:text|fg|foreground|color-text|color-fg|body-color|text-primary)$/i, role: 'text' },
  { pattern: /^--(?:text-muted|muted|text-secondary|subtle-text|color-text-muted|fg-muted)$/i, role: 'mutedText' },
  { pattern: /^--(?:border|border-color|divider|line|color-border)$/i, role: 'border' },
  { pattern: /^--(?:accent|primary|brand|color-accent|color-primary)$/i, role: 'accent' },
  { pattern: /^--(?:link|link-color|color-link)$/i, role: 'link' },
];

const CHUNK_SIZE = 280;

export class TintEngine {
  private mapper: ColorMapper;
  private theme: Theme;
  private active = false;
  private isAlreadyDark = false;
  private skippedReason: 'already-dark' | 'disabled' | undefined;
  private observer: TintObserver;
  private styleEl: HTMLStyleElement | null = null;
  private baseCssText = '';
  private newRules: string[] = [];
  private cssRulesByAttr = new Map<string, string>();
  private buckets = new Map<TintAttr, RuleBucket>();
  private shadowRoots = new Set<ShadowRoot>();
  private shadowSheets = new WeakMap<ShadowRoot, CSSStyleSheet>();
  private shadowStyleEls = new WeakMap<ShadowRoot, HTMLStyleElement>();
  private effectiveBgCache = new WeakMap<Element, RGBA>();
  private appliedCount = 0;
  private flushScheduled = false;
  private pendingScanIds: number[] = [];
  private lastElementCount = 0;
  private rootVarOverrides = '';
  private generation = 0;

  constructor(initialTheme: Theme) {
    this.theme = initialTheme;
    this.mapper = new ColorMapper(initialTheme);
    this.observer = new TintObserver((batch) => this.handleMutationBatch(batch));
    this.initBuckets();
  }

  private initBuckets(): void {
    const defs: Array<[TintAttr, string]> = [
      ['data-tint-bg', 'background-color'],
      ['data-tint-fg', 'color'],
      ['data-tint-bd', 'border-color'],
      ['data-tint-bdt', 'border-top-color'],
      ['data-tint-bdr', 'border-right-color'],
      ['data-tint-bdb', 'border-bottom-color'],
      ['data-tint-bdl', 'border-left-color'],
      ['data-tint-ol', 'outline-color'],
      ['data-tint-fill', 'fill'],
      ['data-tint-stroke', 'stroke'],
      ['data-tint-td', 'text-decoration-color'],
      ['data-tint-caret', 'caret-color'],
      ['data-tint-sh', 'box-shadow'],
    ];
    this.buckets.clear();
    for (const [attr, prop] of defs) {
      this.buckets.set(attr, {
        attr,
        prop,
        valueToId: new Map(),
        nextId: 1,
      });
    }
  }

  public getStatus() {
    return {
      isActive: this.active,
      isAlreadyDark: this.isAlreadyDark,
      appliedCount: this.appliedCount,
      skippedReason: this.skippedReason,
      theme: this.theme,
    };
  }

  /**
   * Detect if the host page already has a dark theme (body/html computed bg lightness < 0.25).
   * Must be called before Tint styles are applied (or with style disabled).
   */
  public detectAlreadyDark(): boolean {
    if (!document.body && !document.documentElement) return false;
    const prevDisabled = this.styleEl?.disabled;
    if (this.styleEl) this.styleEl.disabled = true;

    const candidates = [document.body, document.documentElement];
    let detected = false;
    for (const el of candidates) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const parsed = parseColor(bg);
      if (parsed && parsed.a > 0.35) {
        const oklch = rgbToOklch(parsed);
        if (oklch.l < 0.25) {
          detected = true;
          break;
        }
        detected = false;
        break;
      }
    }

    if (this.styleEl && prevDisabled !== undefined) {
      this.styleEl.disabled = prevDisabled;
    }
    this.isAlreadyDark = detected;
    return detected;
  }

  public apply(theme: Theme, options: { forceOnDark?: boolean } = {}): void {
    const prevGeneration = ++this.generation;
    this.cancelPendingChunks();

    this.theme = { ...theme };
    this.mapper.setTheme(this.theme);

    if (!this.theme.enabled) {
      this.disable();
      this.skippedReason = 'disabled';
      return;
    }

    // Check dark-page detection before injecting when switching from disabled/fresh
    if (!this.active && !options.forceOnDark) {
      this.detectAlreadyDark();
      if (this.isAlreadyDark && this.mapper.isDark) {
        // Respect already-dark sites on automatic apply
        removeEarlyStyle();
        this.skippedReason = 'already-dark';
        return;
      }
    }

    this.skippedReason = undefined;
    this.active = true;

    // Reset rule buckets and attribute cache so theme updates re-compute cleanly
    this.clearAttributes(document);
    for (const shadow of this.shadowRoots) {
      this.clearAttributes(shadow);
    }
    this.initBuckets();
    this.newRules = [];
    this.cssRulesByAttr.clear();
    this.effectiveBgCache = new WeakMap<Element, RGBA>();
    this.appliedCount = 0;

    // Optional bonus: detect & override common :root CSS custom properties
    this.rootVarOverrides = this.computeRootVarOverrides();
    this.baseCssText = this.buildBaseCss();

    this.ensureStyleElement();
    this.syncStyleContent();
    removeEarlyStyle();

    // Walk document + open shadow roots in non-blocking chunks
    const elements = this.collectElements(document);
    this.lastElementCount = elements.length;
    this.processInChunks(elements, document, prevGeneration);

    this.observer.observe(document.documentElement ?? document);
  }

  public disable(): void {
    this.generation++;
    this.cancelPendingChunks();
    this.active = false;
    this.skippedReason = 'disabled';
    this.observer.disconnect();
    removeEarlyStyle();

    this.clearAttributes(document);
    if (this.styleEl) {
      this.styleEl.remove();
      this.styleEl = null;
    }

    for (const shadow of this.shadowRoots) {
      this.clearAttributes(shadow);
      const sheet = this.shadowSheets.get(shadow);
      if (sheet && 'adoptedStyleSheets' in shadow) {
        shadow.adoptedStyleSheets = shadow.adoptedStyleSheets.filter((s) => s !== sheet);
      }
      const styleEl = this.shadowStyleEls.get(shadow);
      if (styleEl) styleEl.remove();
    }
    this.shadowRoots.clear();
    this.appliedCount = 0;
    this.effectiveBgCache = new WeakMap<Element, RGBA>();
    this.mapper.clearCache();
    this.cssRulesByAttr.clear();
    this.newRules = [];
    this.initBuckets();
  }

  private cancelPendingChunks(): void {
    for (const id of this.pendingScanIds) {
      if (typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(id);
      } else {
        clearTimeout(id);
      }
    }
    this.pendingScanIds = [];
  }

  private clearAttributes(root: Document | ShadowRoot): void {
    const selector = TINT_ATTRS.map((a) => `[${a}]`).join(',');
    let nodes: NodeListOf<Element>;
    try {
      nodes = root.querySelectorAll(selector);
    } catch {
      return;
    }
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      for (let j = 0; j < TINT_ATTRS.length; j++) {
        el.removeAttribute(TINT_ATTRS[j]);
      }
    }
  }

  private buildBaseCss(): string {
    const t = this.theme;
    const scheme = this.mapper.isDark ? 'dark' : 'light';
    const dim = clamp(t.imageDim, 0, 1);
    const brightness = 1 - dim * 0.2; // 1.0 down to 0.8

    const parts: string[] = [
      `:root,html{color-scheme:${scheme}!important;${this.rootVarOverrides}}`,
      `html,body{background-color:${t.background}!important;color:${t.text}!important;}`,
      `::selection{background-color:${t.accent}!important;color:${this.mapper.isDark ? '#0b0d12' : '#ffffff'}!important;}`,
      `input,textarea,select{background-color:${t.surface}!important;color:${t.text}!important;border-color:${t.border}!important;caret-color:${t.text}!important;}`,
      `input::placeholder,textarea::placeholder{color:${t.mutedText}!important;}`,
      `a:link{color:${t.link};}`,
    ];

    if (dim > 0.005) {
      const bVal = brightness.toFixed(3);
      parts.push(
        `img,video,picture{filter:brightness(${bVal})!important;transition:filter 160ms ease;}`,
        `img:hover,video:hover,picture:hover{filter:brightness(1)!important;}`,
      );
    }

    return parts.join('\n');
  }

  private computeRootVarOverrides(): string {
    if (!document.documentElement) return '';
    const overrides: string[] = [];
    const seen = new Set<string>();
    const sheets = document.styleSheets;

    for (let i = 0; i < sheets.length; i++) {
      let rules: CSSRuleList;
      try {
        rules = sheets[i].cssRules;
      } catch {
        continue; // Cross-origin stylesheet
      }
      for (let j = 0; j < rules.length; j++) {
        const rule = rules[j];
        if (!(rule instanceof CSSStyleRule)) continue;
        if (rule.selectorText !== ':root' && rule.selectorText !== 'html') continue;
        const style = rule.style;
        for (let k = 0; k < style.length; k++) {
          const prop = style[k];
          if (!prop.startsWith('--') || seen.has(prop)) continue;
          const match = ROOT_CSS_VAR_HINTS.find((h) => h.pattern.test(prop));
          if (match) {
            seen.add(prop);
            overrides.push(`${prop}:${this.theme[match.role]}!important;`);
          }
        }
      }
    }
    return overrides.join('');
  }

  private ensureStyleElement(): void {
    const existing = document.getElementById(MAIN_STYLE_ID) as HTMLStyleElement | null;
    if (existing) {
      this.styleEl = existing;
      return;
    }
    const style = document.createElement('style');
    style.id = MAIN_STYLE_ID;
    style.setAttribute('data-tint-owned', 'true');
    const target = document.head ?? document.documentElement;
    if (target) {
      target.appendChild(style);
      this.styleEl = style;
    }
  }

  private syncStyleContent(): void {
    const fullCss = this.buildFullCss();
    if (this.styleEl && this.styleEl.textContent !== fullCss) {
      this.styleEl.textContent = fullCss;
    }
    // Sync shadow roots via adoptedStyleSheets (fallback to <style>)
    for (const shadow of this.shadowRoots) {
      this.applyShadowStyles(shadow, fullCss);
    }
    this.newRules = [];
  }

  private flushRulesOnly(): void {
    this.flushScheduled = false;
    if (!this.active) return;

    if (this.newRules.length === 0) return;

    // Fast path: append new rules directly to CSSStyleSheet when available
    if (this.styleEl && this.styleEl.sheet) {
      const sheet = this.styleEl.sheet;
      for (let i = 0; i < this.newRules.length; i++) {
        try {
          sheet.insertRule(this.newRules[i], sheet.cssRules.length);
        } catch {
          // Fallback to full text rewrite if insertRule rejects anything
          this.syncStyleContent();
          return;
        }
      }
      if (this.shadowRoots.size > 0) {
        const fullCss = this.buildFullCss();
        for (const shadow of this.shadowRoots) {
          this.applyShadowStyles(shadow, fullCss);
        }
      }
      this.newRules = [];
      return;
    }

    this.syncStyleContent();
  }

  private buildFullCss(): string {
    if (this.cssRulesByAttr.size === 0) return this.baseCssText;
    const chunks = [this.baseCssText];
    for (const rule of this.cssRulesByAttr.values()) {
      chunks.push(rule);
    }
    return chunks.join('\n');
  }

  private applyShadowStyles(shadow: ShadowRoot, fullCss: string): void {
    if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet === 'function') {
      try {
        let sheet = this.shadowSheets.get(shadow);
        if (!sheet) {
          sheet = new CSSStyleSheet();
          this.shadowSheets.set(shadow, sheet);
          shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
        }
        sheet.replaceSync(fullCss);
        return;
      } catch {
        // Fall through to <style> fallback
      }
    }
    let styleEl = this.shadowStyleEls.get(shadow);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.setAttribute('data-tint-owned', 'true');
      shadow.appendChild(styleEl);
      this.shadowStyleEls.set(shadow, styleEl);
    }
    styleEl.textContent = fullCss;
  }

  private internRule(attr: TintAttr, cssValue: string): string {
    const bucket = this.buckets.get(attr)!;
    const existing = bucket.valueToId.get(cssValue);
    if (existing !== undefined) return String(existing);

    const id = bucket.nextId++;
    bucket.valueToId.set(cssValue, id);
    const idStr = String(id);
    const rule = `[${attr}="${idStr}"]{${bucket.prop}:${cssValue}!important;}`;
    this.cssRulesByAttr.set(`${attr}:${idStr}`, rule);
    this.newRules.push(rule);
    return idStr;
  }

  private collectElements(root: Document | ShadowRoot): Element[] {
    const out: Element[] = [];
    const stack: Element[] = [];

    if (root instanceof Document) {
      if (root.documentElement) stack.push(root.documentElement);
    } else {
      const children = root.children;
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }

    while (stack.length > 0) {
      const el = stack.pop()!;
      const tag = el.tagName;
      if (SKIP_TAGS.has(tag)) continue;
      if (el.hasAttribute('data-tint-owned')) continue;
      out.push(el);

      if (el.shadowRoot && el.shadowRoot.mode === 'open') {
        this.registerShadowRoot(el.shadowRoot);
      }

      const children = el.children;
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }
    return out;
  }

  private registerShadowRoot(shadow: ShadowRoot): void {
    if (this.shadowRoots.has(shadow)) return;
    this.shadowRoots.add(shadow);
    this.applyShadowStyles(shadow, this.buildFullCss());
    this.observer.observe(shadow);
    const shadowEls = this.collectElements(shadow);
    if (shadowEls.length > 0) {
      this.processInChunks(shadowEls, shadow, this.generation);
    }
  }

  private processInChunks(
    elements: Element[],
    root: Document | ShadowRoot,
    gen: number,
  ): void {
    if (elements.length === 0) return;

    // First chunk runs synchronously so above-the-fold paints cleanly immediately
    const firstEnd = Math.min(elements.length, CHUNK_SIZE);
    this.processBatch(elements.slice(0, firstEnd), root);
    this.flushRulesOnly();

    let offset = firstEnd;
    const scheduleNext = () => {
      if (gen !== this.generation || !this.active || offset >= elements.length) return;
      const run = () => {
        if (gen !== this.generation || !this.active) return;
        const end = Math.min(elements.length, offset + CHUNK_SIZE);
        this.processBatch(elements.slice(offset, end), root);
        offset = end;
        this.flushRulesOnly();
        if (offset < elements.length) {
          scheduleNext();
        }
      };
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(run, { timeout: 50 });
        this.pendingScanIds.push(id);
      } else {
        const id = window.setTimeout(run, 8);
        this.pendingScanIds.push(id);
      }
    };

    if (offset < elements.length) {
      scheduleNext();
    }
  }

  private handleMutationBatch(batch: Set<Element>): void {
    if (!this.active) return;

    // Temporarily gather unique elements (plus descendants of newly added containers)
    const visited = new Set<Element>();
    const elements: Element[] = [];

    for (const root of batch) {
      if (!root.isConnected) continue;
      if (SKIP_TAGS.has(root.tagName) || root.hasAttribute('data-tint-owned')) continue;
      if (!visited.has(root)) {
        visited.add(root);
        elements.push(root);
      }
      if (root.shadowRoot && root.shadowRoot.mode === 'open') {
        this.registerShadowRoot(root.shadowRoot);
      }
      // Limit deep descendant sweeps per mutation batch for snappy SPAs
      const descendants = root.querySelectorAll('*');
      const limit = Math.min(descendants.length, 400);
      for (let i = 0; i < limit; i++) {
        const child = descendants[i];
        if (SKIP_TAGS.has(child.tagName) || child.hasAttribute('data-tint-owned')) continue;
        if (!visited.has(child)) {
          visited.add(child);
          elements.push(child);
        }
        if (child.shadowRoot && child.shadowRoot.mode === 'open') {
          this.registerShadowRoot(child.shadowRoot);
        }
      }
    }

    if (elements.length > 0) {
      this.processBatch(elements, document);
      if (!this.flushScheduled) {
        this.flushScheduled = true;
        requestAnimationFrame(() => this.flushRulesOnly());
      }
    }
  }

  /**
   * Zero-layout-thrash batch processor:
   * Phase 1: Read all getComputedStyle values into lightweight snapshots.
   * Phase 2: Compute mapped colors (using cache + effective background).
   * Phase 3: Write data-tint-* attributes in a single DOM mutation pass.
   */
  private processBatch(elements: Element[], root: Document | ShadowRoot): void {
    const snapshots: ElementReadSnapshot[] = [];

    // Phase 1: READ ONLY
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!el.isConnected) continue;
      const tag = el.tagName;
      if (SKIP_TAGS.has(tag)) continue;

      const cs = getComputedStyle(el);
      const isMedia = MEDIA_TAGS.has(tag);
      const bgImg = cs.backgroundImage;
      const hasBgImage = Boolean(bgImg && bgImg !== 'none');
      const fontSize = parseFloat(cs.fontSize) || 14;
      const fontWeight = parseInt(cs.fontWeight, 10) || 400;
      const isLargeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const bgRaw = cs.backgroundColor;

      snapshots.push({
        el,
        root,
        tag,
        isSvg: SVG_CONTAINER_TAGS.has(tag),
        isMedia,
        isLink: tag === 'A' || tag === 'AREA',
        hasBgImage,
        isLargeText,
        bgRaw,
        fgRaw: cs.color,
        bdTopRaw: cs.borderTopColor,
        bdRightRaw: cs.borderRightColor,
        bdBottomRaw: cs.borderBottomColor,
        bdLeftRaw: cs.borderLeftColor,
        bdTopWidth: cs.borderTopWidth,
        bdRightWidth: cs.borderRightWidth,
        bdBottomWidth: cs.borderBottomWidth,
        bdLeftWidth: cs.borderLeftWidth,
        outlineRaw: cs.outlineColor,
        outlineWidth: cs.outlineWidth,
        textDecoRaw: cs.textDecorationColor,
        caretRaw: cs.caretColor,
        shadowRaw: cs.boxShadow,
        fillRaw: SVG_CONTAINER_TAGS.has(tag) ? cs.fill : '',
        strokeRaw: SVG_CONTAINER_TAGS.has(tag) ? cs.stroke : '',
        bgParsed: parseColor(bgRaw),
      });
    }

    // Phase 2: MAP (pure JS, cached)
    const writes: StyleWriteOp[] = [];
    for (let i = 0; i < snapshots.length; i++) {
      const s = snapshots[i];
      if (s.isMedia) continue; // Leave img, video, canvas, picture untouched

      const attrs: Array<[TintAttr, string]> = [];
      const clearAttrs: TintAttr[] = [];

      // Effective background inherited from nearest ancestor with opaque/semi-opaque mapped bg
      let effectiveBg = this.lookupAncestorBg(s.el);

      // Background (skip if element uses background-image url/gradient so hero art & icons stay crisp)
      if (!s.hasBgImage && s.bgParsed && s.bgParsed.a > 0.004) {
        const mappedBg = this.mapper.mapColorRgba(s.bgRaw, 'background', {
          effectiveBg,
        });
        if (mappedBg) {
          const cssBg = rgbaToCss(mappedBg);
          attrs.push(['data-tint-bg', this.internRule('data-tint-bg', cssBg)]);
          effectiveBg = mappedBg.a >= 0.99 ? mappedBg : this.mapper.compositeOver(mappedBg, effectiveBg);
          this.effectiveBgCache.set(s.el, effectiveBg);
        }
      } else {
        this.effectiveBgCache.set(s.el, effectiveBg);
      }

      // Text color
      if (s.fgRaw) {
        const mappedFg = this.mapper.mapColor(s.fgRaw, 'text', {
          effectiveBg,
          isLargeText: s.isLargeText,
          isLink: s.isLink,
        });
        if (mappedFg) {
          attrs.push(['data-tint-fg', this.internRule('data-tint-fg', mappedFg)]);
        }
      }

      // Borders (collapse to single shorthand attribute when all 4 sides match)
      const hasTop = s.bdTopWidth !== '0px';
      const hasRight = s.bdRightWidth !== '0px';
      const hasBottom = s.bdBottomWidth !== '0px';
      const hasLeft = s.bdLeftWidth !== '0px';

      if (hasTop && hasRight && hasBottom && hasLeft &&
          s.bdTopRaw === s.bdRightRaw && s.bdRightRaw === s.bdBottomRaw && s.bdBottomRaw === s.bdLeftRaw) {
        const mappedBd = this.mapper.mapColor(s.bdTopRaw, 'border', { effectiveBg });
        if (mappedBd) {
          attrs.push(['data-tint-bd', this.internRule('data-tint-bd', mappedBd)]);
        }
      } else {
        if (hasTop) {
          const c = this.mapper.mapColor(s.bdTopRaw, 'border', { effectiveBg });
          if (c) attrs.push(['data-tint-bdt', this.internRule('data-tint-bdt', c)]);
        }
        if (hasRight) {
          const c = this.mapper.mapColor(s.bdRightRaw, 'border', { effectiveBg });
          if (c) attrs.push(['data-tint-bdr', this.internRule('data-tint-bdr', c)]);
        }
        if (hasBottom) {
          const c = this.mapper.mapColor(s.bdBottomRaw, 'border', { effectiveBg });
          if (c) attrs.push(['data-tint-bdb', this.internRule('data-tint-bdb', c)]);
        }
        if (hasLeft) {
          const c = this.mapper.mapColor(s.bdLeftRaw, 'border', { effectiveBg });
          if (c) attrs.push(['data-tint-bdl', this.internRule('data-tint-bdl', c)]);
        }
      }

      // Outline color
      if (s.outlineWidth !== '0px' && s.outlineRaw) {
        const c = this.mapper.mapColor(s.outlineRaw, 'border', { effectiveBg });
        if (c) attrs.push(['data-tint-ol', this.internRule('data-tint-ol', c)]);
      }

      // Text decoration color
      if (s.textDecoRaw && s.textDecoRaw !== s.fgRaw) {
        const c = this.mapper.mapColor(s.textDecoRaw, 'text', { effectiveBg, isLink: s.isLink });
        if (c) attrs.push(['data-tint-td', this.internRule('data-tint-td', c)]);
      }

      // Caret color on inputs/editable fields
      if (s.tag === 'INPUT' || s.tag === 'TEXTAREA' || (s.el as HTMLElement).isContentEditable) {
        if (s.caretRaw) {
          const c = this.mapper.mapColor(s.caretRaw, 'text', { effectiveBg });
          if (c) attrs.push(['data-tint-caret', this.internRule('data-tint-caret', c)]);
        }
      }

      // SVG fill & stroke
      if (s.isSvg) {
        if (s.fillRaw && s.fillRaw !== 'none') {
          const c = this.mapper.mapColor(s.fillRaw, 'icon', { effectiveBg });
          if (c) attrs.push(['data-tint-fill', this.internRule('data-tint-fill', c)]);
        }
        if (s.strokeRaw && s.strokeRaw !== 'none') {
          const c = this.mapper.mapColor(s.strokeRaw, 'icon', { effectiveBg });
          if (c) attrs.push(['data-tint-stroke', this.internRule('data-tint-stroke', c)]);
        }
      }

      // Optional box-shadow softening on dark themes
      if (s.shadowRaw && s.shadowRaw !== 'none' && !s.hasBgImage) {
        const mappedShadow = this.mapper.mapBoxShadow(s.shadowRaw);
        if (mappedShadow) {
          attrs.push(['data-tint-sh', this.internRule('data-tint-sh', mappedShadow)]);
        }
      }

      if (attrs.length > 0 || clearAttrs.length > 0) {
        writes.push({ el: s.el, attrs, clearAttrs });
      }
    }

    // Phase 3: WRITE ONLY
    for (let i = 0; i < writes.length; i++) {
      const w = writes[i];
      for (let j = 0; j < w.attrs.length; j++) {
        const [k, v] = w.attrs[j];
        if (w.el.getAttribute(k) !== v) {
          w.el.setAttribute(k, v);
        }
      }
      for (let j = 0; j < w.clearAttrs.length; j++) {
        w.el.removeAttribute(w.clearAttrs[j]);
      }
    }
    this.appliedCount += writes.length;
  }

  private lookupAncestorBg(el: Element): RGBA {
    let curr = el.parentElement;
    while (curr) {
      const cached = this.effectiveBgCache.get(curr);
      if (cached) return cached;
      curr = curr.parentElement;
    }
    // Check shadow host if inside a ShadowRoot
    const rootNode = el.getRootNode();
    if (rootNode instanceof ShadowRoot) {
      const hostCached = this.effectiveBgCache.get(rootNode.host);
      if (hostCached) return hostCached;
    }
    return this.mapper.backgroundRgba;
  }

  public get lastScannedCount(): number {
    return this.lastElementCount;
  }
}
