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
  esc,
  type Figure,
  fmt,
  GAP,
  INNER,
  PAD,
  type Rendered,
  STYLES,
  W,
} from "./canvas.ts";
import type { Fonts } from "./fonts.ts";
import { languageColor } from "./colors.ts";
import { achievements } from "./achievements.ts";
import { clock, peakStart, zoneName } from "./habits.ts";
import type { Palette, Theme } from "./palette.ts";
import {
  busiestWeekday,
  duration,
  repoLanguageShares,
  streaks,
  wakatimeLanguageShares,
} from "./stats.ts";
import type { CardData, TopReposPeriod } from "./types.ts";

/** Every part of the card, in the order the full card draws them. */
export const SECTIONS = [
  "totals",
  "calendar",
  "hours",
  "languages",
  "achievements",
  "starred",
  "stargazers",
  "activity",
  "sponsors",
  "followers",
] as const;

export type Section = (typeof SECTIONS)[number];

/** Section names separated by commas or spaces, drawn in the order given. Empty or "all" is the full card. */
export function parseSections<S extends string>(input: string, all: readonly S[]): readonly S[] {
  const names = [...new Set(input.toLowerCase().split(/[\s,]+/).filter(Boolean))];
  if (!names.length || names.includes("all")) return all;
  return names.map((name) => {
    const section = all.find((s) => s === name);
    if (!section) throw new Error(`sections must be from ${all.join(", ")}, not "${name}"`);
    return section;
  });
}

export function render(
  data: CardData,
  theme: Theme,
  t: Palette,
  fonts: Fonts,
  now: Date,
  period: TopReposPeriod,
  timezone: string,
  sections: readonly Section[] = SECTIONS,
): Rendered {
  const c = canvas(theme, t, fonts);
  const { out, text, rule, measure, fit } = c;

  // No header: the name, avatar, bio and follower count are already on the profile page.
  // Headings need less room above them than the figures do.
  let y = sections[0] === "totals" ? PAD - 4 : PAD - 16;

  const days = data.calendar;
  const habits = sections.includes("hours") ? data.habits : null;
  const cw = COL;
  const left = PAD;
  const right = PAD + cw + GAP;


  const draw: Record<Section, () => void> = {
    // Headline figures
    totals() {
      const figures: Figure[] = [
        [data.totals.commits, "commits"],
        [data.totals.prs, "pull requests opened"],
        [data.totals.reviews, "pull requests reviewed"],
        [data.contributedTo, "repositories contributed to"],
      ];
      const ex = data.extras;
      // A smaller stat under each headline figure, related to the one above it.
      const minor: Figure[] = ex
        ? [
            [ex.stars, "stars earned"],
            [data.totals.issues, "issues opened"],
            [ex.issueComments, "issue comments"],
            [ex.organizations, "organizations"],
          ]
        : [];
      y = drawFigures(c, y + (sections[0] === "totals" ? 44 : 64), figures, minor);
      rule(y);
    },

    // Calendar
    calendar() {
      y += 32;
      text(PAD, y, "The last twelve months", "heading");
      text(W - PAD, y, `${fmt(data.yearTotal)} contributions`, "meta", "end");

      y = drawCalendar(c, y, days);
      const { current, longest } = streaks(days);
      const facts = [`Longest streak ${longest} days`];
      if (current > 1) facts.push(`currently on day ${current}`);
      // Without the hourly chart there's no habits section, so its facts go here instead.
      if (!habits) {
        facts.push(`busiest on ${busiestWeekday(days)}s`);
        if (data.wakatime)
          facts.push(
            `${duration(data.wakatime.dailyAverage)} a day in the editor this week`,
          );
      }
      text(PAD, y, facts.join("  \u00b7  "), "meta");

      drawCalendarLegend(c, y);

      y += 22;
      rule(y);
    },

    // Habits
    hours() {
      if (habits) {
        const habitLine = [`busiest on ${busiestWeekday(days)}s`];
        if (data.wakatime)
          habitLine.push(
            `${duration(data.wakatime.dailyAverage)} a day in the editor this week`,
          );
        y += 32;
        text(PAD, y, "When the work happens", "heading");
        text(
          W - PAD,
          y,
          `last ${habits.events} pushes, PRs and reviews, ${zoneName(habits.timezone)}`,
          "meta",
          "end",
        );
        const chartTop = y + 18;
        const chartH = 44;
        const slot = INNER / 24;
        const peak = Math.max(1, ...habits.hours);
        const start = peakStart(habits.hours);
        const peakHours = new Set([start, (start + 1) % 24, (start + 2) % 24]);
        habits.hours.forEach((n, h) => {
          const bh = n ? Math.max((n / peak) * chartH, 2) : 1;
          const colour = peakHours.has(h) ? t.accents[0] : t.faint;
          out.push(
            `<rect x="${(PAD + h * slot + 2).toFixed(1)}" y="${(chartTop + chartH - bh).toFixed(1)}" ` +
              `width="${(slot - 4).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${colour}" ` +
              // Left to right, with the peak hours landing a beat after their neighbours.
              // Then, for hours with any work, a ripple in which each bar stretches up from its
              // base in turn, every 12s, out of step with the calendar's. Empty hours stay still.
              (n
                ? `class="a-hour a-stretch"${delay(900 + h * 25 + (peakHours.has(h) ? 150 : 0), 3200 + h * 60)}>`
                : `class="a-hour"${delay(900 + h * 25)}>`) +
              `<title>${n} at ${clock(h)}</title></rect>`,
          );
        });
        for (const h of [0, 6, 12, 18])
          text(PAD + h * slot + 2, chartTop + chartH + 16, clock(h), "small");
        y = chartTop + chartH + 40;
        habitLine.unshift(
          `Mostly between ${clock(start)} and ${clock((start + 3) % 24)}`,
        );
        text(PAD, y, habitLine.join("  \u00b7  "), "meta");
        y += 22;
        rule(y);
      }
    },

    // Languages | where the commits went
    languages() {
      y += 32;

      // Editor time from WakaTime when it's there, otherwise bytes across repositories.
      const waka = data.wakatime;
      const shares = waka
        ? wakatimeLanguageShares(waka.languages)
        : repoLanguageShares(data.languages);
      text(left, y, waka ? "Languages this week" : "Languages", "heading");
      text(
        left + cw,
        y,
        waka
          ? `${duration(waka.totalSeconds)} in the editor`
          : "by repository size",
        "meta",
        "end",
      );
      // A week without public commits falls back to the year rather than an empty column.
      const week =
        period === "week" && data.topReposWeek?.length ? data.topReposWeek : null;
      const topRepos = week ?? data.topRepos;
      text(right, y, `Most commits this ${week ? "week" : "year"}`, "heading");
      const top = y + 20;

      let ly = drawLanguages(c, top, shares, ({ share, value }) =>
        waka ? duration(value) : `${(share * 100).toFixed(1)}%`,
      );
      if (waka?.editors.length) {
        const total = waka.editors.reduce((sum, e) => sum + e.seconds, 0) || 1;
        const editors = waka.editors
          .slice(0, 3)
          .map((e) => `${e.name} ${Math.round((e.seconds / total) * 100)}%`)
          .join("  \u00b7  ");
        ly += 4;
        text(left, ly, fit("meta", `Editors: ${editors}`, cw), "meta");
        ly += 22;
      }

      const ry = drawRanked(c, top, topRepos.map((r) => ({ name: r.name, count: r.commits })));

      y = Math.max(ly, ry) + 12;
      rule(y);
    },

    // Achievements
    achievements() {
      const { shown: won, unlocked } = achievements(data, now);
      if (won.length) {
        y += 32;
        text(PAD, y, "Achievements", "heading");
        text(W - PAD, y, `${won.length} of ${unlocked} unlocked`, "meta", "end");
        const ax = [left, right];
        let rowY = y + 32;
        won.forEach((a, i) => {
          const x = ax[i % 2]!;
          const ay = rowY + Math.floor(i / 2) * 44;
          // The tier as four pips, coloured like the heatmap: one more lit per tier.
          for (let p = 0; p < 4; p++) {
            const lit = p < a.tier;
            const fill = lit ? t.levels[p + 1] : t.levels[0];
            // Lit pips hop in turn like a level meter, each achievement a little after the last.
            const anim = lit
              ? ` class="a-pip"${delay(1500 + i * 180 + p * 110)}`
              : "";
            out.push(
              `<rect x="${x + p * 8}" y="${ay - 9}" width="6" height="10" rx="1.5" fill="${fill}"${anim}/>`,
            );
          }
          const tx = x + 42;
          text(tx, ay, a.title, "title");
          if (a.rank) {
            const px = tx + measure("title", a.title) + 8;
            const room = x + cw - px;
            const label = a.rank;
            const w = measure("small", label) + 12;
            if (w <= room) {
              out.push(
                `<rect x="${px.toFixed(1)}" y="${ay - 12}" width="${w.toFixed(1)}" height="16" rx="8" fill="none" stroke="${t.rule}"/>`,
              );
              text(px + 6, ay, label, "small");
            }
          }
          text(tx, ay + 17, fit("meta", a.detail, x + cw - tx), "meta");
        });
        y = rowY + Math.ceil(won.length / 2) * 44 - 8;
        rule(y);
      }
    },

    // Recently starred
    starred() {
      const starred = data.starred;
      if (starred?.length) {
        y += 32;
        text(PAD, y, "Recently starred", "heading");
        y += 10;
        for (const r of starred) {
          y += 26;
          const when = `starred ${ago(r.starredAt, now)}`;
          text(W - PAD, y, when, "meta", "end");
          text(
            PAD,
            y,
            fit("title", r.name, INNER - measure("meta", when) - 24),
            "title",
          );
          // Up to two lines of description, with an ellipsis if there's more.
          const lines = fonts.wrap("body", r.description, STYLES.meta.size, INNER);
          lines.slice(0, 2).forEach((line, i) => {
            y += 19;
            text(
              PAD,
              y,
              i === 1 && lines.length > 2
                ? fit("meta", `${line}\u2026`, INNER)
                : line,
              "meta",
            );
          });
          y += 21;
          let sx = PAD;
          if (r.language) {
            out.push(
              `<rect x="${sx}" y="${y - 9}" width="9" height="9" rx="4.5" fill="${languageColor(r.language, theme, t.muted)}"/>`,
            );
            sx += 15;
          }
          const facts = [
            r.language,
            r.license,
            `${compact(r.stars)} stars`,
            `${compact(r.forks)} forks`,
          ]
            .filter(Boolean)
            .join("  \u00b7  ");
          text(sx, y, facts, "num");
          y += 6;
        }
        y += 20;
        rule(y);
      }
    },

    // Stars on the user's own repositories
    stargazers() {
      const gazers = data.stargazers;
      if (gazers?.length) {
        y += 32;
        text(PAD, y, "New stars on my repositories", "heading");
        text(W - PAD, y, "newest first", "meta", "end");
        const size = 20;
        y += 10;
        gazers.forEach((g, i) => {
          y += 28;
          const when = ago(g.starredAt, now);
          text(W - PAD, y, when, "meta", "end");
          const cy = y - 4.5;
          if (g.avatar) {
            const id = `sg-${theme}-${i}`;
            out.push(
              `<clipPath id="${id}"><circle cx="${PAD + size / 2}" cy="${cy}" r="${size / 2}"/></clipPath>`,
              `<image href="${g.avatar}" x="${PAD}" y="${cy - size / 2}" width="${size}" height="${size}" clip-path="url(#${id})"/>`,
            );
          } else {
            out.push(
              `<circle cx="${PAD + size / 2}" cy="${cy}" r="${size / 2}" fill="${t.rule}"/>`,
            );
          }
          // "someone  starred  repo", with the repository cut short if the line runs long.
          let x = PAD + size + 10;
          const room = W - PAD - measure("meta", when) - 24;
          const who = fit("title", g.login, (room - x) / 2);
          text(x, y, who, "title");
          x += measure("title", who) + 6;
          text(x, y, "starred", "meta");
          x += measure("meta", "starred") + 6;
          text(x, y, fit("title", g.repo, room - x), "title");
        });
        y += 26;
        rule(y);
      }
    },

    // Recent activity
    activity() {
      const activity = data.activity;
      if (activity?.length) {
        y += 32;
        text(PAD, y, "Recent activity", "heading");
        text(W - PAD, y, "public repositories only", "meta", "end");
        // Each kind takes the colour of the headline figure it adds to.
        const dot: Record<string, string> = {
          push: t.accents[0],
          pr: t.accents[1],
          review: t.accents[2],
          issue: t.accents[3],
          comment: t.accents[3],
        };
        y += 10;
        activity.forEach((a, i) => {
          y += 26;
          const when = ago(a.at, now);
          text(W - PAD, y, when, "meta", "end");
          const colour = dot[a.kind] ?? t.faint;
          out.push(
            `<circle cx="${PAD + 4}" cy="${y - 4.5}" r="4" fill="${colour}"/>`,
          );
          // The newest item gets the same ring as today's calendar cell, a beat behind it.
          if (i === 0)
            out.push(
              `<circle cx="${PAD + 4}" cy="${y - 4.5}" r="4" fill="none" stroke="${colour}" class="a-pulse"${delay(2800)}/>`,
            );
          const tx = PAD + 18;
          text(
            tx,
            y,
            fit("title", a.title, W - PAD - tx - measure("meta", when) - 24),
            "title",
          );
          y += 19;
          text(
            tx,
            y,
            fit(
              "meta",
              [a.repo, a.detail].filter(Boolean).join("  \u00b7  "),
              W - PAD - tx,
            ),
            "meta",
          );
          y += 4;
        });
        y += 22;
        rule(y);
      }
    },

    // Sponsoring
    sponsors() {
      const sp = data.sponsorships;
      if (sp && (sp.sponsees.length || sp.totalCents)) {
        y += 32;
        text(PAD, y, "Sponsoring", "heading");
        const since = new Date(sp.since).toLocaleDateString("en-GB", {
          month: "long",
          year: "numeric",
        });
        const people = `${sp.count} ${sp.count === 1 ? "person or organization" : "people and organizations"}`;
        const summary = sp.totalCents
          ? `$${(sp.totalCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} to ${people} since ${since}`
          : `${people} since ${since}`;
        text(W - PAD, y, summary, "meta", "end");

        // Avatar and name for each sponsee, flowing onto new lines as needed.
        const size = 24;
        let cx = PAD;
        let cy = y + 22;
        sp.sponsees.forEach((s, i) => {
          const w = size + 8 + measure("row", s.login) + 22;
          if (cx + w - 22 > W - PAD && cx > PAD) {
            cx = PAD;
            cy += size + 12;
          }
          if (s.avatar) {
            const id = `sp-${theme}-${i}`;
            out.push(
              `<clipPath id="${id}"><circle cx="${cx + size / 2}" cy="${cy + size / 2}" r="${size / 2}"/></clipPath>`,
              `<image href="${s.avatar}" x="${cx}" y="${cy}" width="${size}" height="${size}" clip-path="url(#${id})"/>`,
            );
          } else {
            out.push(
              `<circle cx="${cx + size / 2}" cy="${cy + size / 2}" r="${size / 2}" fill="${t.rule}"/>`,
            );
          }
          text(cx + size + 8, cy + size / 2 + 4.5, s.login, "row");
          cx += w;
        });
        y = cy + size + 20;
        rule(y);
      }
    },

    // Followers
    followers() {
      const followers = data.followerList;
      if (followers?.length) {
        y += 32;
        text(PAD, y, "Followers", "heading");
        const total = data.followers ?? followers.length;
        text(W - PAD, y, `${fmt(total)} followers, newest first`, "meta", "end");
        // Two full rows of avatars spread edge to edge.
        const size = 24;
        const cols = Math.floor((INNER + 6) / (size + 6));
        const step = (INNER - size) / (cols - 1);
        const shown = followers.slice(0, cols * 2);
        const top = y + 20;
        shown.forEach((f, i) => {
          const fx = PAD + (i % cols) * step;
          const fy = top + Math.floor(i / cols) * (size + 8);
          const r = size / 2;
          if (f.avatar) {
            const id = `fl-${theme}-${i}`;
            out.push(
              `<g><title>${esc(f.login)}</title>` +
                `<clipPath id="${id}"><circle cx="${(fx + r).toFixed(1)}" cy="${fy + r}" r="${r}"/></clipPath>` +
                `<image href="${f.avatar}" x="${fx.toFixed(1)}" y="${fy}" width="${size}" height="${size}" clip-path="url(#${id})"/></g>`,
            );
          } else {
            out.push(
              `<circle cx="${(fx + r).toFixed(1)}" cy="${fy + r}" r="${r}" fill="${t.rule}"/>`,
            );
          }
        });
        y = top + Math.ceil(shown.length / cols) * (size + 8) + 12;
        rule(y);
      }
    },
  };
  for (const section of sections) draw[section]();

  y = drawFooter(c, y, "Counts include private contributions. Private repositories are not named.", now, timezone);

  return c.finish(y + 22);
}
