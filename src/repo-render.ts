import {
  ago,
  canvas,
  COL,
  compact,
  delay,
  drawCalendar,
  drawCalendarLegend,
  drawFigures,
  drawFooter,
  drawLanguages,
  drawRanked,
  fmt,
  GAP,
  INNER,
  PAD,
  type Rendered,
  STYLES,
  W,
} from "./canvas.ts";
import type { Fonts } from "./fonts.ts";
import type { Palette, Theme } from "./palette.ts";
import { busiestWeekday, repoLanguageShares } from "./stats.ts";
import type { RepoData } from "./types.ts";

/** Every part of the repository card, in the order the full card draws them. */
export const REPO_SECTIONS = ["about", "totals", "calendar", "stars", "languages", "releases", "merged"] as const;

export type RepoSection = (typeof REPO_SECTIONS)[number];

/** How many contributors are named. */
const TOP_CONTRIBUTORS = 6;

const plural = (n: number, word: string) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

/** The next 1, 2 or 5 times a power of ten, and at least one whole star. */
function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  return ([1, 2, 5].find((m) => m * power >= rough) ?? 10) * power;
}

/** Starts of years, or of months when the history is short, at most eight or so. */
function dateTicks(from: number, to: number): { at: number; label: string }[] {
  const start = new Date(from);
  const months = (to - from) / (30.44 * 86_400_000);
  const every = months > 24 ? 12 * Math.ceil(months / 12 / 8) : Math.max(Math.ceil(months / 8), 1);
  const ticks: { at: number; label: string }[] = [];
  // Whole years count from January. Months count from the first full one.
  for (let m = every >= 12 ? 12 : start.getUTCMonth() + 1; ; m += every) {
    const date = new Date(Date.UTC(start.getUTCFullYear(), m, 1));
    if (date.getTime() > to) return ticks;
    const label = date.toLocaleString("en-US", {
      timeZone: "UTC",
      ...(every >= 12 ? { year: "numeric" } : { month: "short", year: "numeric" }),
    });
    ticks.push({ at: date.getTime(), label });
  }
}

export function renderRepo(
  data: RepoData,
  theme: Theme,
  t: Palette,
  fonts: Fonts,
  now: Date,
  timezone: string,
  sections: readonly RepoSection[] = REPO_SECTIONS,
): Rendered {
  const c = canvas(theme, t, fonts);
  const { out, text, rule, measure, fit } = c;

  let y = sections[0] === "totals" ? PAD - 4 : PAD - 16;

  const draw: Record<RepoSection, () => void> = {
    // GitHub shows the README below the list of files, far from the repository's own title.
    about() {
      y += 40;
      text(PAD, y, fit("name", data.fullName.split("/")[1]!, INNER), "name");
      const lines = fonts.wrap("body", data.description ?? "", STYLES.bio.size, INNER);
      y += 6;
      lines.slice(0, 3).forEach((line, i) => {
        y += 20;
        // An ellipsis if there's more, and for a single word too long for the line.
        text(PAD, y, fit("bio", i === 2 && lines.length > 3 ? `${line}\u2026` : line, INNER), "bio");
      });
      y += 22;
      rule(y);
    },

    totals() {
      const people = data.contributors;
      y = drawFigures(
        c,
        y + (sections[0] === "totals" ? 44 : 64),
        [
          [data.stars, "stars"],
          [data.forks, "forks"],
          [data.commits, "commits"],
          [people ? `${fmt(people.length)}${data.moreContributors ? "+" : ""}` : "\u2013", "contributors"],
        ],
        [
          [data.releaseCount, "releases"],
          [data.openIssues, "open issues"],
          [data.mergedPrs, "merged PRs"],
          [data.openPrs, "open PRs"],
        ],
      );
      rule(y);
    },

    calendar() {
      const days = data.calendar;
      if (!days?.length) return;
      const total = days.reduce((sum, d) => sum + d.count, 0);
      y += 32;
      text(PAD, y, "The last twelve months", "heading");
      text(W - PAD, y, `${plural(total, "commit")} to ${data.branch}`, "meta", "end");
      y = drawCalendar(c, y, days);
      const active = days.filter((d) => d.count);
      text(
        PAD,
        y,
        active.length
          ? [
              `Commits on ${plural(active.length, "day")}`,
              `busiest on ${busiestWeekday(days)}s`,
              `last commit ${ago(active.at(-1)!.date, now)}`,
            ].join("  \u00b7  ")
          : "No commits in this time",
        "meta",
      );
      drawCalendarLegend(c, y);
      y += 22;
      rule(y);
    },

    // One line for the running total, over a faint fill
    stars() {
      const points = data.starHistory;
      if (!points || points.length < 2) return;
      y += 32;
      text(PAD, y, "Star history", "heading");
      text(W - PAD, y, plural(data.stars, "star"), "meta", "end");

      const left = PAD + 36;
      const right = W - PAD - 6; // room for the dot at the end
      const top = y + 24;
      const base = top + 120;
      const from = Date.parse(points[0]!.at);
      const span = Math.max(Date.parse(points.at(-1)!.at) - from, 1);
      const max = Math.max(...points.map((p) => p.stars));
      const px = (at: number) => left + ((at - from) / span) * (right - left);
      const py = (stars: number) => base - (stars / max) * (base - top);

      // The chart stretches to reach today, so only the stars themselves count as a change.
      const key = points.slice(0, -1).map((p) => `${p.at} ${p.stars}`).join("\n");
      c.rolling(key, () => {
        const step = niceStep(max / 4);
        for (let n = 0; n <= max; n += step) {
          out.push(`<line x1="${left}" x2="${right}" y1="${py(n).toFixed(1)}" y2="${py(n).toFixed(1)}" class="rule"/>`);
          text(left - 8, py(n) + 4, compact(n), "small", "end");
        }
        for (const { at, label } of dateTicks(from, from + span)) {
          // Leave off a label that would run past the edge of the card.
          if (px(at) + measure("small", label) <= W - PAD) text(px(at), base + 18, label, "small");
        }

        const line = points.map((p) => `${px(Date.parse(p.at)).toFixed(1)},${py(p.stars).toFixed(1)}`).join(" L");
        const colour = t.accents[0];
        const end = `cx="${right}" cy="${py(points.at(-1)!.stars).toFixed(1)}" r="4"`;
        out.push(
          `<path d="M${line} L${right},${base} L${left},${base} Z" fill="${colour}" fill-opacity="0.1" class="a-fade"${delay(1500)}/>`,
          // The line draws itself from the first star to today, then the dot lands on its end. Lengths
          // are fractions of the line, so the timing is the same whatever its shape.
          `<path d="M${line}" pathLength="1" fill="none" stroke="${colour}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" class="a-draw"${delay(600)}/>`,
          // A glint that runs along the line every 10s, like the one on the language bar. A static card doesn't show it.
          `<path d="M${line}" pathLength="1" fill="none" stroke="#fff" stroke-opacity="${theme === "dark" ? 0.6 : 0.45}" stroke-width="2" opacity="0" class="a-glint"${delay(4500)}/>`,
          `<circle ${end} fill="${colour}" class="a-cell"${delay(1900)}/>`,
          // The ring is hidden until then too, or it would wait at the end of a line that isn't there yet.
          `<g class="a-fade"${delay(1900)}><circle ${end} fill="none" stroke="${colour}" class="a-pulse"${delay(2300)}/></g>`,
        );
      });
      y = base + 40;
      rule(y);
    },

    // Languages | who made the commits
    languages() {
      // Unlike on a profile, markup and config count: they may be what the repository is for.
      const shares = repoLanguageShares(data.languages, 6, new Set());
      const people = (data.contributors ?? []).slice(0, TOP_CONTRIBUTORS);
      if (!shares.length && !people.length) return;
      y += 32;
      const top = y + 20;
      let bottom = top;
      if (shares.length) {
        text(PAD, y, "Languages", "heading");
        text(PAD + COL, y, "by size", "meta", "end");
        bottom = drawLanguages(c, top, shares, ({ share }) => `${(share * 100).toFixed(1)}%`);
      }
      if (people.length) {
        text(PAD + COL + GAP, y, "Top contributors", "heading");
        text(W - PAD, y, "by commits", "meta", "end");
        bottom = Math.max(bottom, drawRanked(c, top, people.map((p) => ({ name: p.login, count: p.commits }))));
      }
      y = bottom + 12;
      rule(y);
    },

    releases() {
      const releases = data.releases;
      if (!releases?.length) return;
      y += 32;
      text(PAD, y, "Latest releases", "heading");
      text(W - PAD, y, plural(data.releaseCount, "release"), "meta", "end");
      y += 10;
      releases.forEach((r, i) => {
        const extra = [r.tag === r.name ? "" : r.tag, r.prerelease ? "pre-release" : ""].filter(Boolean).join("  \u00b7  ");
        row(i, t.accents[0], r.name, [extra, ago(r.at, now)].filter(Boolean).join("  \u00b7  "));
      });
      y += 26;
      rule(y);
    },

    merged() {
      const merged = data.merged;
      if (!merged?.length) return;
      y += 32;
      text(PAD, y, "Recently merged", "heading");
      text(W - PAD, y, "bots left out", "meta", "end");
      y += 10;
      merged.forEach((p, i) => row(i, t.accents[1], `#${p.number} ${p.title}`, `${p.author}  \u00b7  ${ago(p.at, now)}`));
      y += 26;
      rule(y);
    },
  };

  /** One line of a list, with a ring that keeps pulsing out from the newest. */
  function row(i: number, colour: string, title: string, aside: string) {
    y += 26;
    const note = fit("meta", aside, INNER / 2);
    text(W - PAD, y, note, "meta", "end");
    const dot = `cx="${PAD + 4}" cy="${y - 4.5}" r="4"`;
    out.push(`<circle ${dot} fill="${colour}"/>`);
    if (i === 0) out.push(`<circle ${dot} fill="none" stroke="${colour}" class="a-pulse"/>`);
    text(PAD + 18, y, fit("title", title, INNER - 18 - measure("meta", note) - 24), "title");
  }

  for (const section of sections) draw[section]();

  y = drawFooter(c, y, `Commits are counted on the ${data.branch} branch. Bots are not counted as contributors.`, now, timezone);
  return c.finish(y + 22);
}
