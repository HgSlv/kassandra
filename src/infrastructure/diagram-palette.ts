export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** The one accent colour of the presentation chrome and of flowchart node borders. */
export const ACCENT = '#0B5CAD';
export const ACCENT_TINT = '#E3EEF9';
export const GROUND = '#f4f4f4';

/**
 * Neutral greys of the navigation pill, whose fill is white at 94% over the ground (#F0F0F0 at
 * worst). Text is at least 4.5:1 on it; the icon and the hairlines are non-text elements.
 */
export const NAV_FILL = 'rgba(255, 255, 255, 0.94)';
export const NAV_BORDER = '#D6D6D6';
export const NAV_ICON = '#6B6B6B';
export const NAV_TEXT = '#1F1F1F';
export const NAV_TEXT_MUTED = '#4D4D4D';
export const NAV_SEPARATOR = '#6B6B6B';

interface C4Colours {
  readonly fill: string;
  readonly stroke: string;
}

/** Every fill carries white text (mermaid hardcodes it) at WCAG AA or better. */
const C4_PALETTE: Readonly<Record<string, C4Colours>> = {
  person: { fill: '#08427B', stroke: '#052C52' },
  system: { fill: '#1168BD', stroke: '#0C4A8A' },
  container: { fill: '#2877C6', stroke: '#1A5A9E' },
  component: { fill: '#1F7A8C', stroke: '#14606F' },
  external_person: { fill: '#5C5C5C', stroke: '#404040' },
  external_system: { fill: '#6B6B6B', stroke: '#4A4A4A' },
  external_container: { fill: '#6B6B6B', stroke: '#4A4A4A' },
  external_component: { fill: '#6B6B6B', stroke: '#4A4A4A' }
};

const C4_VARIANT_SUFFIXES = ['', '_db', '_queue'];

function c4Config(): Record<string, string | number> {
  const config: Record<string, string | number> = {
    messageFontFamily: FONT,
    boundaryFontFamily: FONT,
    messageFontSize: 14
  };
  for (const [type, colours] of Object.entries(C4_PALETTE)) {
    for (const suffix of C4_VARIANT_SUFFIXES) {
      // Plain `person` has no db/queue variant in mermaid; unknown keys are ignored.
      config[`${type}${suffix}_bg_color`] = colours.fill;
      config[`${type}${suffix}_border_color`] = colours.stroke;
      config[`${type}${suffix}FontFamily`] = FONT;
    }
  }
  return config;
}

export const MERMAID_CONFIG = {
  theme: 'base',
  fontFamily: FONT,
  themeVariables: {
    fontFamily: FONT,
    background: GROUND,
    primaryColor: ACCENT_TINT,
    primaryTextColor: '#1A1A1A',
    primaryBorderColor: ACCENT,
    secondaryColor: '#F0F0F0',
    tertiaryColor: GROUND,
    lineColor: '#444444',
    textColor: '#1A1A1A',
    edgeLabelBackground: GROUND
  },
  c4: c4Config()
} as const;
