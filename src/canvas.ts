import { createHash } from "node:crypto";
import { languageColor } from "./colors.ts";
import { FAMILY, type Face, type Fonts } from "./fonts.ts";
import type { Palette, Theme } from "./palette.ts";
import type { Share } from "./stats.ts";
import type { Day } from "./types.ts";

// The look shared by the profile card (render.ts) and the repository card (repo-render.ts).

export const W = 820;
export const PAD = 36;
/** This project, linked in the footer and in a comment in each SVG, so anyone who sees a card can find it. */
const SOURCE = "https://github.com/megasanjay/metrics";
/** The project that inspired this one, credited in the comment but not on the card itself. */
const INSPIRATION = "https://github.com/lowlighter/metrics";
export const INNER = W - PAD * 2;
/** Two side-by-side columns: languages and top repositories. */
export const GAP = 48;
export const COL = (INNER - GAP) / 2;
/** Width of the light band that crosses the language bar. */
const SHINE = 60;

/** Calendar squares, and the distance from one to the next. */
const CELL = 10;
const STEP = 13.5;

// Each text style: which font, what size, and whether it uses the muted colour.
export const STYLES = {
  name: { face: "display", size: 30 },
  heading: { face: "display", size: 17 },
  title: { face: "display", size: 14 },
  bio: { face: "body", size: 14, muted: true },
  meta: { face: "body", size: 12.5, muted: true },
  label: { face: "body", size: 12.5, muted: true },
  row: { face: "body", size: 13 },
  small: { face: "body", size: 11, muted: true },
  figure: { face: "mono", size: 30 },
  num: { face: "mono", size: 12.5, muted: true },
  minor: { face: "mono", size: 15 },
} satisfies Record<string, { face: Face; size: number; muted?: boolean }>;

type Style = keyof typeof STYLES;

export const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const fmt = (n: number) => n.toLocaleString("en-US");

/** 785, 7.4k, 12.3k */
export const compact = (n: number) =>
  n
    .toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })
    .toLowerCase();

/** today, yesterday, 4 days ago, 3 weeks ago, 5 months ago */
export function ago(iso: string, now: Date): string {
  const days = Math.floor(
    (now.getTime() - new Date(iso).getTime()) / 86_400_000,
  );
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/**
 * Nothing moves for this long after the card loads. Embedded in a page (an <img> on
 * github.com), the card's clock starts while the browser is still decoding its avatars
 * and fonts and the page is still running its own scripts, so motion in that window
 * drops frames and visibly hitches. Holding everything back lets the first paint
 * finish before the entrance starts.
 */
const LEAD = 700;

/**
 * Entrance animation: an inline delay for an element with one of the a-* classes
 * that toSvg defines. The markup holds each element's final state, so a viewer
 * that ignores animation, or one set to reduce motion, shows the static card.
 */
export const delay = (...ms: number[]) =>
  ` style="animation-delay:${ms.map((m) => `${Math.round(LEAD + m)}ms`).join(",")}"`;

export interface Rendered {
  width: number;
  height: number;
  body: string;
  /** The body without the parts that move with the date alone, for telling whether anything else changed. */
  key: string;
}

/** What the drawing functions below need: where to draw, and how to measure text. */
export type Canvas = ReturnType<typeof canvas>;

export function canvas(theme: Theme, t: Palette, fonts: Fonts) {
  const out: string[] = [];

  const text = (
    x: number,
    y: number,
    s: string,
    style: Style,
    anchor?: "end",
  ) => {
    fonts.use(STYLES[style].face, s);
    const a = anchor ? ` text-anchor="${anchor}"` : "";
    out.push(
      `<text x="${+x.toFixed(1)}" y="${+y.toFixed(1)}" class="${style}"${a}>${esc(s)}</text>`,
    );
  };
  const rule = (y: number) =>
    out.push(
      `<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" class="rule"/>`,
    );
  const measure = (style: Style, s: string) =>
    fonts.width(STYLES[style].face, s, STYLES[style].size);
  const fit = (style: Style, s: string, max: number) =>
    fonts.fit(STYLES[style].face, s, STYLES[style].size, max);

  const daily: { from: number; to: number; key: string }[] = [];
  /** Draw something that shifts as days pass. For spotting changes, key stands in for what it draws. */
  const rolling = (key: string, draw: () => void) => {
    const from = out.length;
    draw();
    daily.push({ from, to: out.length, key });
  };
  const finish = (height: number): Rendered => {
    const stable = [...out];
    for (const { from, to, key } of daily.toReversed()) stable.splice(from, to - from, key);
    return { width: W, height, body: out.join("\n"), key: stable.join("\n") };
  };

  return { out, text, rule, measure, fit, rolling, finish, theme, t };
}

/** A number, or text such as "500+", and its label. */
export type Figure = [value: number | string, label: string];

const figure = (n: number | string) => (typeof n === "number" ? fmt(n) : n);

/** A row of headline figures with its baseline at y, and optionally a smaller one under each. Returns the new y. */
export function drawFigures(c: Canvas, y: number, figures: Figure[], minor: Figure[] = []): number {
  const { out, text, measure, fit, t } = c;
  const col = INNER / figures.length;
  figures.forEach(([n, label], i) => {
    const x = PAD + col * i;
    out.push(
      `<rect x="${x}" y="${y - 40}" width="20" height="3" fill="${t.accents[i]}" class="a-x"${delay(i * 90)}/>`,
    );
    text(x, y, figure(n), "figure");
    text(x, y + 21, label, "label");
  });
  y += 44;
  if (minor.length) {
    y += 6;
    minor.forEach(([n, label], i) => {
      const x = PAD + col * i;
      out.push(
        `<circle cx="${x + 3}" cy="${y - 4.5}" r="3" fill="${t.accents[i]}"/>`,
      );
      const num = figure(n);
      text(x + 12, y, num, "minor");
      const lx = x + 12 + measure("minor", num) + 6;
      text(lx, y, fit("label", label, x + col - 16 - lx), "label");
    });
    y += 24;
  }
  return y;
}

/** The calendar grid below a heading at y. Returns the baseline for the line of facts under it. */
export function drawCalendar(c: Canvas, y: number, days: Day[]): number {
  // A new day moves the grid along, so only the days with something on them count as a change.
  const active = days.filter((d) => d.count).map((d) => `${d.date} ${d.count} ${c.t.levels[d.level]}`);
  let bottom = y;
  c.rolling(active.join("\n"), () => {
    bottom = drawGrid(c, y, days);
  });
  return bottom;
}

function drawGrid(c: Canvas, y: number, days: Day[]): number {
  const { out, text, t } = c;
  const gridX = PAD + 30;
  const gridY = y + 30;
  const offset = new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay(); // weeks start on Sunday

  let lastLabelX = -100;
  days.forEach((d, i) => {
    const slot = i + offset;
    const wk = Math.floor(slot / 7);
    const dow = slot % 7;
    const cx = gridX + wk * STEP;
    const cy = gridY + dow * STEP;
    const date = new Date(`${d.date}T00:00:00Z`);
    // Label the column where a new month starts.
    if (
      (dow === 0 || i === 0) &&
      date.getUTCDate() <= 7 &&
      cx - lastLabelX > 30
    ) {
      text(
        cx,
        gridY - 9,
        date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
        "small",
      );
      lastLabelX = cx;
    }
    // Two delays on active days: the entrance, then a wave in which each coloured dot swells
    // on its own, a step behind the dot to its left and above it, so it ripples diagonally
    // across the grid every 9s. Empty days only get the entrance.
    const anim =
      d.level > 0
        ? ` class="a-cell a-wave"${delay(200 + wk * 18, 2400 + wk * 18 + dow * 60)}`
        : ` class="a-cell"${delay(200 + wk * 18)}`;
    out.push(
      `<rect x="${cx}" y="${cy}" width="${CELL}" height="${CELL}" rx="2" fill="${t.levels[d.level]}"${anim}>` +
        `<title>${d.count} on ${d.date}</title></rect>`,
    );
  });
  // A ring that keeps pulsing out from today's cell.
  {
    const slot = days.length - 1 + offset;
    out.push(
      `<rect x="${gridX + Math.floor(slot / 7) * STEP}" y="${gridY + (slot % 7) * STEP}" width="${CELL}" height="${CELL}" rx="2" ` +
        `fill="none" stroke="${t.accents[0]}" class="a-pulse"/>`,
    );
  }
  for (const [dow, name] of [
    [1, "Mon"],
    [3, "Wed"],
    [5, "Fri"],
  ] as const) {
    text(PAD, gridY + dow * STEP + 8.5, name, "small");
  }

  return gridY + 7 * STEP + 26;
}

/** The "less to more" key, at the right of the line of facts. */
export function drawCalendarLegend(c: Canvas, y: number): void {
  const { out, text, measure, t } = c;
  const more = W - PAD - measure("small", "more");
  const lx = more - 6 - 4 * STEP - CELL;
  text(lx - 6, y, "less", "small", "end");
  t.levels.forEach((colour, i) => {
    out.push(
      `<rect x="${lx + i * STEP}" y="${y - 9}" width="${CELL}" height="${CELL}" rx="2" fill="${colour}"/>`,
    );
  });
  text(more, y, "more", "small");
}

/** The language bar and the list under it, in the left column. Returns the new y. */
export function drawLanguages(c: Canvas, top: number, shares: Share[], label: (share: Share) => string): number {
  const { out, text, theme, t } = c;
  const colorOf = (name: string) =>
    name === "Everything else" ? t.rule : languageColor(name, theme, t.muted);
  let bx = PAD;
  // The segments sweep in together, as one bar.
  out.push(`<g class="a-x"${delay(1100)}>`);
  for (const { name, share } of shares) {
    const w = Math.max(share * COL - 2, 1);
    out.push(
      `<rect x="${bx.toFixed(1)}" y="${top}" width="${w.toFixed(1)}" height="8" fill="${colorOf(name)}"/>`,
    );
    bx += share * COL;
  }
  out.push("</g>");
  // A band of light that crosses the bar every 10s. It rests outside the clip, so a
  // static card doesn't show it.
  out.push(
    `<linearGradient id="shine-${theme}"><stop offset="0" stop-color="#fff" stop-opacity="0"/>` +
      `<stop offset="0.5" stop-color="#fff" stop-opacity="${theme === "dark" ? 0.35 : 0.6}"/>` +
      `<stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
    `<clipPath id="lang-${theme}"><rect x="${PAD}" y="${top}" width="${COL}" height="8"/></clipPath>`,
    `<g clip-path="url(#lang-${theme})"><rect x="${PAD - SHINE}" y="${top}" width="${SHINE}" height="8" ` +
      `fill="url(#shine-${theme})" class="a-shine"/></g>`,
  );
  let ly = top + 34;
  for (const entry of shares) {
    const { name } = entry;
    out.push(
      `<rect x="${PAD}" y="${ly - 9}" width="9" height="9" rx="4.5" fill="${colorOf(name)}"/>`,
    );
    text(PAD + 16, ly, name, "row");
    text(
      PAD + COL,
      ly,
      label(entry),
      "num",
      "end",
    );
    ly += 22;
  }
  return ly;
}

/** Names with counts and a thin bar each, in the right column. Returns the new y. */
export function drawRanked(c: Canvas, top: number, rows: { name: string; count: number }[]): number {
  const { out, text, measure, fit, t } = c;
  const right = PAD + COL + GAP;
  const most = Math.max(1, ...rows.map((r) => r.count));
  let ry = top + 8;
  rows.forEach((r, i) => {
    const count = fmt(r.count);
    text(right, ry, fit("row", r.name, COL - measure("num", count) - 16), "row");
    text(right + COL, ry, count, "num", "end");
    const w = Math.max((r.count / most) * COL, 2);
    out.push(
      `<rect x="${right}" y="${ry + 6}" width="${w.toFixed(1)}" height="2" fill="${t.accents[0]}" fill-opacity="0.7" class="a-repo"` +
        // The entrance, then each bar thickens in turn every 7s.
        delay(1200 + i * 70, 3600 + i * 120) +
        "/>",
    );
    ry += 26;
  });
  return ry;
}

/** The small print: a note, the date and where the card comes from. Returns the new y. */
export function drawFooter(c: Canvas, y: number, note: string, now: Date, timezone: string): number {
  const { text } = c;
  y += 24;
  text(
    PAD,
    y,
    note,
    "small",
  );
  const updated = now.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: timezone,
  });
  c.rolling("", () => text(W - PAD, y, `Updated ${updated}`, "small", "end"));
  y += 18;
  text(PAD, y, `Make your own with ${SOURCE.replace("https://", "")}`, "small");
  return y;
}

/** A fingerprint of a card that stays the same when only the date has moved on. */
function fingerprint(r: Rendered, t: Palette, label: string): string {
  // Fonts are left out, as they hold the characters of the date.
  return createHash("sha256").update(svg({ ...r, body: r.key }, t, "", label, "")).digest("hex").slice(0, 16);
}

/** The fingerprint written in a card by toSvg. */
export const readFingerprint = (card: string) => /<metadata>[^<]*Content ([0-9a-f]{16})/.exec(card)?.[1];

export function toSvg(r: Rendered, t: Palette, fontFaces: string, label: string): string {
  return svg(r, t, fontFaces, label, `. Content ${fingerprint(r, t, label)}`);
}

function svg(r: Rendered, t: Palette, fontFaces: string, label: string, note: string): string {
  const classes = Object.entries(STYLES)
    .map(([name, s]) => {
      const fill = "muted" in s && s.muted ? t.muted : t.ink;
      return `.${name} { font-family: ${FAMILY[s.face]}; font-size: ${s.size}px; fill: ${fill}; }`;
    })
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="${r.height}" viewBox="0 0 ${r.width} ${r.height}" role="img" aria-label="${esc(label)}">
<!-- Card generated by ${SOURCE}
     Inspired by ${INSPIRATION}
     Want one? Setup guide: ${SOURCE}#readme -->
<metadata>Generated by ${SOURCE}, inspired by ${INSPIRATION}${note}</metadata>
<style>
${fontFaces}
${classes}
.figure { letter-spacing: -0.5px; }
.rule { stroke: ${t.rule}; stroke-width: 1; }
@media (prefers-reduced-motion: no-preference) {
  .a-x, .a-y, .a-hour, .a-repo, .a-shine, .a-cell, .a-pulse, .a-pip { transform-box: fill-box; }
  .a-x { transform-origin: left; animation: grow-x 700ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-y { transform-origin: bottom; animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-hour { transform-origin: bottom; animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-stretch { animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards, stretch 12s ease-in-out infinite; }
  @keyframes stretch { 0%, 6%, 100% { transform: scaleY(1); } 3% { transform: scaleY(1.2); } }
  .a-repo { transform-origin: left; animation: grow-x 700ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards, thicken 7s ease-in-out infinite; }
  .a-shine { animation: shine 10s ease-in-out ${3000 + LEAD}ms infinite backwards; }
  @keyframes thicken { 0%, 8%, 100% { transform: scaleY(1); } 4% { transform: scaleY(2); } }
  @keyframes shine { from { transform: translateX(0); } 16%, to { transform: translateX(${COL + SHINE}px); } }
  .a-cell { transform-origin: center; animation: cell-in 400ms ease-out backwards; }
  .a-wave { animation: cell-in 400ms ease-out backwards, bob 9s ease-in-out infinite; }
  @keyframes bob { 0%, 6%, 100% { transform: scale(1); } 3% { transform: scale(1.25); } }
  .a-pulse { transform-origin: center; animation: pulse 2.4s ease-out ${1600 + LEAD}ms infinite backwards; }
  .a-pip { transform-origin: bottom; animation: pip 5s ease-in-out infinite backwards; }
  @keyframes pip { 0%, 8%, 100% { transform: scaleY(1); } 4% { transform: scaleY(1.45); } }
  .a-draw { animation: draw 1400ms cubic-bezier(0.4, 0, 0.2, 1) backwards; }
  @keyframes draw { from { stroke-dasharray: 1 1; stroke-dashoffset: 1; } to { stroke-dasharray: 1 1; stroke-dashoffset: 0; } }
  .a-fade { animation: fade 700ms ease-out backwards; }
  @keyframes fade { from { opacity: 0; } }
  .a-glint { opacity: 1; stroke-dasharray: 0.07 1.1; animation: glint 10s ease-in-out infinite backwards; }
  @keyframes glint { from { stroke-dashoffset: 0.08; } 16%, to { stroke-dashoffset: -1.01; } }
  @keyframes grow-x { from { transform: scaleX(0); } }
  @keyframes grow-y { from { transform: scaleY(0); } }
  @keyframes cell-in { from { opacity: 0; transform: scale(0.4); } }
  @keyframes pulse { from { opacity: 0.9; transform: scale(1); } 70%, to { opacity: 0; transform: scale(2.4); } }
}
</style>
${r.body}
</svg>
`;
}
