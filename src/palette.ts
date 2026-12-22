export type Theme = "light" | "dark";

export interface Palette {
  ink: string;
  muted: string;
  rule: string;
  /** Quiet marks: off-peak hours. */
  faint: string;
  /** Heatmap, empty to busiest. */
  levels: string[];
  /** One colour per headline figure: commits, PRs, reviews, repositories. The first is the chosen colour. */
  accents: [string, string, string, string];
}

export const DEFAULT_COLOR = "orange";

/** Names accepted as a colour, besides any hex value. */
export const PRESETS: Record<string, string> = {
  orange: "#f05100",
  amber: "#e17100",
  green: "#2da44e",
  teal: "#009689",
  blue: "#155dfc",
  purple: "#8250df",
  pink: "#e60076",
  red: "#e7000b",
  gray: "#62748e",
};

// Slate and orange, picked by hand. Other colours keep the slate and swap out the orange.
const ORANGE: Record<Theme, Palette> = {
  light: {
    ink: "#1d293d",
    muted: "#62748e",
    rule: "#e2e8f0",
    faint: "#cad5e2",
    levels: ["#f1f5f9", "#ffd7a8", "#ff8b1a", "#f05100", "#9f2d00"],
    accents: ["#f05100", "#0084d1", "#009966", "#ec003f"],
  },
  dark: {
    ink: "#e2e8f0",
    muted: "#90a1b9",
    rule: "#314158",
    faint: "#45556c",
    levels: ["#1d293d", "#7e2a0c", "#c53c00", "#fe6e00", "#ffb96d"],
    accents: ["#ff8b1a", "#00bcff", "#00d492", "#ff637e"],
  },
};

/** Stand-ins for a secondary accent that looks too much like the chosen colour. */
const SPARES: Record<Theme, string[]> = {
  light: ["#f05100", "#7f22fe"],
  dark: ["#ff8b1a", "#a684ff"],
};

/** Lightness and share of the chosen colour's chroma for heatmap levels 1 to 4, modelled on the orange. */
const RAMP: Record<Theme, [lightness: number, chroma: number][]> = {
  light: [[0.9, 0.35], [0.76, 0.8], [0.62, 1], [0.44, 0.75]],
  dark: [[0.38, 0.55], [0.53, 0.9], [0.69, 1], [0.84, 0.55]],
};

/** Lightness the accent is held to, so it stands out from the page behind it. */
const ACCENT_RANGE: Record<Theme, [min: number, max: number]> = { light: [0.3, 0.66], dark: [0.7, 0.88] };

/** Secondary accents closer than this to the chosen hue, in degrees, are swapped out. */
const MIN_HUE_GAP = 32;

/** OKLCH: lightness 0-1, chroma, and hue in radians. */
type Lch = [l: number, c: number, h: number];

/** The palettes for a preset name or a hex colour (#rgb or #rrggbb, with or without the #). */
export function palettes(color: string): Record<Theme, Palette> {
  const hex = parseColor(color);
  if (hex === PRESETS[DEFAULT_COLOR]) return ORANGE;
  return { light: build("light", hex), dark: build("dark", hex) };
}

function parseColor(input: string): string {
  const key = input.trim().toLowerCase();
  if (Object.hasOwn(PRESETS, key)) return PRESETS[key]!;
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(key)?.[1];
  if (!digits)
    throw new Error(`color must be ${Object.keys(PRESETS).join(", ")}, or a hex value like #8250df, not "${input}"`);
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits}`;
}

function build(theme: Theme, hex: string): Palette {
  const base = ORANGE[theme];
  const [l, c, h] = toLch(hex);
  const [min, max] = ACCENT_RANGE[theme];
  // Greys have no meaningful hue, so nothing can clash with them.
  const clashes = (other: string) => c > 0.05 && hueGap(h, toLch(other)[2]) < MIN_HUE_GAP;
  const spares = SPARES[theme].filter((s) => !clashes(s));
  const [, ...others] = base.accents;
  const [prs, reviews, repos] = others.map((a) => (clashes(a) ? (spares.shift() ?? a) : a)) as [string, string, string];
  return {
    ...base,
    levels: [base.levels[0]!, ...RAMP[theme].map(([rl, rc]) => toHex([rl, c * rc, h]))],
    accents: [l >= min && l <= max ? hex : toHex([Math.min(Math.max(l, min), max), c, h]), prs, reviews, repos],
  };
}

function hueGap(a: number, b: number): number {
  const d = (Math.abs(a - b) * 180) / Math.PI;
  return Math.min(d, 360 - d);
}

function toLch(hex: string): Lch {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const lc = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mc = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const sc = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * lc - 2.428592205 * mc + 0.4505937099 * sc;
  const B = 0.0259040371 * lc + 0.7827717662 * mc - 0.808675766 * sc;
  return [0.2104542553 * lc + 0.793617785 * mc - 0.0040720468 * sc, Math.hypot(A, B), Math.atan2(B, A)];
}

/** Back to hex, giving up chroma until the colour fits in sRGB. */
function toHex([l, c, h]: Lch): string {
  for (let chroma = c; ; chroma -= 0.004) {
    const rgb = toLinear(l, Math.max(chroma, 0), h);
    if (chroma > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue;
    return `#${rgb
      .map((v) => {
        const x = Math.min(Math.max(v, 0), 1);
        const s = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
        return Math.round(s * 255).toString(16).padStart(2, "0");
      })
      .join("")}`;
  }
}

function toLinear(l: number, c: number, h: number): number[] {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const lc = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mc = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sc = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
  ];
}
