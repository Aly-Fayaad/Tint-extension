import type { EarlyThemeCache } from '../shared/types';

export const EARLY_STYLE_ID = 'tint-early';

export function buildEarlyCss(cache: EarlyThemeCache): string {
  const scheme = cache.isDark ? 'dark' : 'light';
  return [
    `html{background-color:${cache.background}!important;color:${cache.text}!important;color-scheme:${scheme}!important;}`,
    `body{background-color:${cache.background}!important;color:${cache.text}!important;}`,
  ].join('');
}

export function injectEarlyStyle(cache: EarlyThemeCache): void {
  const existing = document.getElementById(EARLY_STYLE_ID) as HTMLStyleElement | null;
  const css = buildEarlyCss(cache);
  if (existing) {
    existing.textContent = css;
    return;
  }
  const style = document.createElement('style');
  style.id = EARLY_STYLE_ID;
  style.setAttribute('data-tint-owned', 'true');
  style.textContent = css;
  const parent = document.head ?? document.documentElement;
  if (parent) {
    parent.prepend(style);
  }
}

export function removeEarlyStyle(): void {
  const el = document.getElementById(EARLY_STYLE_ID);
  if (el) el.remove();
}
