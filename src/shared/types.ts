export type Theme = {
  enabled: boolean;
  preset?: string;
  background: string; // hex
  surface: string;
  text: string;
  mutedText: string;
  accent: string;
  link: string;
  border: string;
  accentStrength: number; // 0 to 1
  imageDim: number; // 0 to 1 (0 = no dimming, 1 = max dimming down to brightness 0.8)
  contrastBoost: number; // 0 to 1
};

export type ThemeColors = Pick<
  Theme,
  'background' | 'surface' | 'text' | 'mutedText' | 'accent' | 'link' | 'border'
>;

export type ThemePreset = {
  id: string;
  name: string;
  isDark: boolean;
  colors: ThemeColors;
  accentStrength?: number;
  imageDim?: number;
  contrastBoost?: number;
};

export type Settings = {
  defaultTheme: Theme;
  applyToAllSites: boolean;
  onboardingSeen: boolean;
};

export type EarlyThemeCache = {
  enabled: boolean;
  background: string;
  text: string;
  surface: string;
  isDark: boolean;
};

export type ExportBundle = {
  version: 1;
  exportedAt: string;
  settings: Settings;
  sites: Record<string, Theme>;
};

export type PageStatus = {
  supported: boolean;
  reason?: 'restricted' | 'pdf' | 'error';
  hostname: string;
  isAlreadyDark: boolean;
  isActive: boolean;
  appliedCount: number;
  skippedReason?: 'already-dark' | 'disabled' | 'restricted';
  theme: Theme;
};
