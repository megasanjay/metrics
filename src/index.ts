/**
 * Render profile-light.svg and profile-dark.svg.
 *
 *   METRICS_TOKEN=... [WAKATIME_USER=...] pnpm render megasanjay
 *   pnpm render --sample data.json      # from saved data, no API calls
 *   pnpm render megasanjay --save data.json
 *   pnpm render megasanjay --color purple       # a preset name or a hex value
 *   pnpm render megasanjay --sections calendar,languages --name small   # only some parts
 *   pnpm render megasanjay/vue3-marquee         # a repository card: repo-light.svg and repo-dark.svg
 *   pnpm dev megasanjay                          # every preset colour, on one page in preview/
 *
 * action.yml runs this same script and passes its inputs as environment variables:
 * CARD_REPO, COLOR, SECTIONS, FILENAME, TIMEZONE, TOP_REPOS_PERIOD ("week" or "year"), WAKATIME_USER and METRICS_TOKEN.
 *
 * Outside CI, fetched data is cached in .cache/ for CACHE_HOURS, so re-rendering while
 * working on the layout or colours doesn't hit the APIs again. Pass --fresh to ignore the cache.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { parseArgs } from "node:util";
import { Fonts } from "./fonts.ts";
import { fetchCard } from "./github.ts";
import { fetchWakaTime } from "./wakatime.ts";
import { fetchHabits } from "./habits.ts";
import { fetchSponsorships } from "./sponsors.ts";
import { fetchAchievements } from "./achievements.ts";
import { fetchStargazers, fetchStarred } from "./starred.ts";
import { fetchFollowers } from "./followers.ts";
import { fetchActivity } from "./activity.ts";
import { DEFAULT_COLOR, type Palette, palettes, PRESETS, type Theme } from "./palette.ts";
import { readFingerprint, type Rendered, toSvg } from "./canvas.ts";
import { parseSections, render, SECTIONS } from "./render.ts";
import { fetchRepo } from "./repo.ts";
import { REPO_SECTIONS, renderRepo } from "./repo-render.ts";
import type { CardData, RepoData, TopReposPeriod } from "./types.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sample: { type: "string" },
    save: { type: "string" },
    out: { type: "string", default: "." },
    color: { type: "string", default: process.env.COLOR || DEFAULT_COLOR },
    sections: { type: "string", default: process.env.SECTIONS || "all" },
    name: { type: "string", default: process.env.FILENAME },
    "all-colors": { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
  },
});

/** How long a local cache of fetched data stays good. */
const CACHE_HOURS = 6;
const CACHE_DIR = ".cache";
const useCache = !process.env.CI;

const period = (process.env.TOP_REPOS_PERIOD || "week") as TopReposPeriod;
if (period !== "week" && period !== "year") {
  console.error(`TOP_REPOS_PERIOD must be "week" or "year", not "${period}"`);
  process.exit(1);
}

const timezone = process.env.TIMEZONE || "UTC";
try {
  new Intl.DateTimeFormat("en-US", { timeZone: timezone });
} catch {
  console.error(`TIMEZONE must be a name like "Europe/Berlin", not "${timezone}"`);
  process.exit(1);
}

// Saved data says which card it is for. Otherwise "owner/name" asks for a repository card, and a username for a profile card.
const sample = values.sample
  ? (JSON.parse(readFileSync(values.sample, "utf8")) as CardData | RepoData)
  : null;
const repo = process.env.CARD_REPO || (positionals[0]?.includes("/") ? positionals[0] : "");
if (repo && !/^[\w-]+\/[\w.-]+$/.test(repo)) {
  console.error(`repo must look like "owner/name", not "${repo}"`);
  process.exit(1);
}
const isRepo = sample ? "fullName" in sample : !!repo;

const name = values.name || (isRepo ? "repo" : "profile");
if (!/^[\w.-]+$/.test(name)) {
  console.error(`filename can only use letters, numbers, ".", "-" and "_", not "${name}"`);
  process.exit(1);
}

let palette: ReturnType<typeof palettes>;
let draw: (data: CardData | RepoData, theme: Theme, t: Palette, fonts: Fonts, now: Date) => Rendered;
try {
  if (isRepo) {
    const sections = parseSections(values.sections, REPO_SECTIONS);
    draw = (data, theme, t, fonts, now) => renderRepo(data as RepoData, theme, t, fonts, now, timezone, sections);
  } else {
    const sections = parseSections(values.sections, SECTIONS);
    draw = (data, theme, t, fonts, now) => render(data as CardData, theme, t, fonts, now, period, timezone, sections);
  }
  palette = palettes(values.color);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const started = performance.now();
const secs = (from: number) => `${((performance.now() - from) / 1000).toFixed(1)}s`;

/** Run one fetch, logging when it starts, how long it took and what came back. */
async function step<T>(label: string, work: Promise<T>, summary: (value: NonNullable<T>) => string): Promise<T> {
  const t0 = performance.now();
  console.log(`  ... ${label}`);
  try {
    const value = await work;
    console.log(
      value == null
        ? `  --  ${label}: nothing returned, section left off (${secs(t0)})`
        : `  ok  ${label}: ${summary(value)} (${secs(t0)})`,
    );
    return value;
  } catch (err) {
    console.error(`  !!  ${label} failed after ${secs(t0)}: ${(err as Error).message}`);
    throw err;
  }
}

async function fetchProfile(token: string, login: string): Promise<CardData> {
  if (!process.env.WAKATIME_USER) console.log("  (no WAKATIME_USER, WakaTime will be skipped)");
  const [card, wakatime, habits, sponsorships, achievements, starred, stargazers, followerList, activity] = await Promise.all([
    step("profile and contributions", fetchCard(token, login), (c) =>
      `${c.yearTotal} contributions this year, ${c.totals.commits} commits all time, ` +
      `${Object.keys(c.languages).length} languages, ${c.topRepos.length} top repositories`),
    step("WakaTime", fetchWakaTime(process.env.WAKATIME_USER), (w) =>
      `${Math.round(w.totalSeconds / 3600)}h this week, ${w.languages.length} languages`),
    step("work hours", fetchHabits(token, login, timezone), (h) => `${h.events} events`),
    step("sponsorships", fetchSponsorships(token, login), (s) =>
      `${s.count} sponsored, ${s.sponsees.length} public`),
    step("achievement counts", fetchAchievements(token, login), (a) =>
      `${a.publicRepos} public repositories, ${a.commits?.total ?? "no"} public commits checked`),
    step("recently starred", fetchStarred(token, login), (r) => r.map((x) => x.name).join(", ")),
    step("stars on own repositories", fetchStargazers(token, login), (s) =>
      s.map((x) => `${x.login} on ${x.repo}`).join(", ")),
    step("followers", fetchFollowers(token, login), (f) =>
      `${f.length} avatars, ${f.filter((x) => !x.avatar).length} failed to download`),
    step("recent activity", fetchActivity(token, login), (a) => `${a.length} items`),
  ]);
  return { ...card, wakatime, habits, sponsorships, achievements, starred, stargazers, followerList, activity };
}

async function load(): Promise<CardData | RepoData> {
  if (sample) {
    console.log(`Loading saved data from ${values.sample}`);
    return sample;
  }
  const target = repo || positionals[0] || process.env.GITHUB_REPOSITORY_OWNER;
  const cacheFile = target && `${CACHE_DIR}/${target.replace("/", "--")}.data.json`;
  if (useCache && cacheFile && !values.fresh && existsSync(cacheFile)) {
    const ageHours = (Date.now() - statSync(cacheFile).mtimeMs) / 3_600_000;
    if (ageHours < CACHE_HOURS) {
      console.log(`Using cached data from ${cacheFile} (${ageHours.toFixed(1)}h old, --fresh to refetch)`);
      return JSON.parse(readFileSync(cacheFile, "utf8")) as CardData | RepoData;
    }
    console.log(`Cache ${cacheFile} is ${ageHours.toFixed(1)}h old, refetching`);
  }
  const token = process.env.METRICS_TOKEN;
  // A public repository can be read without a token, within GitHub's hourly limit.
  if (!target || (!token && !isRepo)) {
    console.error("usage: METRICS_TOKEN=... [WAKATIME_USER=...] pnpm render <login or owner/name>");
    process.exit(1);
  }
  console.log(`Fetching data for ${target}`);
  const data = isRepo ? await fetchRepo(token, repo, posix.normalize(`${values.out}/${name}-light.svg`), step) : await fetchProfile(token!, target);
  console.log(`Fetched everything in ${secs(started)}`);
  if (values.save) {
    writeFileSync(values.save, JSON.stringify(data, null, 2));
    console.log(`Saved data to ${values.save}`);
  }
  if (useCache) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(cacheFile!, JSON.stringify(data));
    console.log(`Cached data in ${cacheFile}`);
  }
  return data;
}

const data = await load();
if ("habits" in data && data.habits) {
  // Hours are counted when the data is fetched. Data saved before the time zone was recorded is Pacific.
  data.habits.timezone ??= "America/Los_Angeles";
  if (data.habits.timezone !== timezone)
    console.warn(`Saved work hours are in ${data.habits.timezone}, not ${timezone}. Fetch again (--fresh) to recount them.`);
}
const fonts = new Fonts();
const now = new Date();
const themes: Theme[] = ["light", "dark"];

// One card normally. With --all-colors, one per preset, plus --color if it isn't a preset.
const allColors = values["all-colors"];
const cards = allColors
  ? [...new Set([values.color.trim().toLowerCase(), ...Object.keys(PRESETS)])].map((color) => ({
      color,
      name: `${name}-${color.replace("#", "")}`,
      palette: palettes(color),
    }))
  : [{ color: values.color, name, palette }];
const out = allColors && values.out === "." ? "preview" : values.out;

// Lay out every card first so the font subsets cover every character drawn.
console.log("Laying out the card");
const rendered = cards.flatMap((card) =>
  themes.map((theme) => {
    const t = card.palette[theme];
    return { file: `${card.name}-${theme}.svg`, t, r: draw(data, theme, t, fonts, now) };
  }),
);
console.log("Subsetting fonts");
const fontFaces = await fonts.fontFaces();

mkdirSync(out, { recursive: true });
const label = `GitHub activity for ${"fullName" in data ? data.fullName : data.login}`;
const files = rendered.map(({ file, t, r }) => ({ file, r, svg: toSvg(r, t, fontFaces, label) }));
// In a workflow, leave cards alone when only the date has moved on, so there is nothing to commit.
const unchanged =
  !!process.env.CI &&
  files.every(
    ({ file, svg }) =>
      existsSync(`${out}/${file}`) && readFingerprint(readFileSync(`${out}/${file}`, "utf8")) === readFingerprint(svg),
  );
if (unchanged) console.log("Nothing but the date has changed, keeping the current files");
for (const { file, r, svg } of unchanged ? [] : files) {
  writeFileSync(`${out}/${file}`, svg);
  console.log(`Wrote ${out}/${file} (${r.width}x${r.height}, ${Math.round(Buffer.byteLength(svg) / 1024)} KB)`);
}
if (allColors) {
  // Each colour as a row, light beside dark, on GitHub's own page backgrounds. Cards from earlier
  // runs in the same folder are listed too, so profile and repository cards can be seen together.
  const order = cards.map((c) => c.color.replace("#", ""));
  const groups = new Map<string, string[]>();
  for (const file of readdirSync(out).sort()) {
    const [, group, color] = /^(.+)-([a-z0-9]+)-light\.svg$/.exec(file) ?? [];
    if (group && color) groups.set(group, [...(groups.get(group) ?? []), color]);
  }
  const place = (color: string) => (order.includes(color) ? order.indexOf(color) : order.length);
  const rows = [...groups].flatMap(([group, colors]) => [
    `<h1>${group}</h1>`,
    ...colors
      .sort((a, b) => place(a) - place(b))
      .map(
        (color) =>
          `<h2>${color}</h2>\n<div><img src="${group}-${color}-light.svg" alt=""><img src="${group}-${color}-dark.svg" alt="" class="dark"></div>`,
      ),
  ]);
  writeFileSync(
    `${out}/index.html`,
    `<!doctype html>
<meta charset="utf-8">
<title>Card colors</title>
<style>
body { margin: 24px; font-family: system-ui, sans-serif; background: #d1d9e0; }
div { display: flex; gap: 16px; }
img { width: calc(50% - 8px); max-width: 820px; background: #fff; }
.dark { background: #0d1117; }
</style>
${rows.join("\n")}
`,
  );
  console.log(`Open ${out}/index.html to compare the colors`);
}
console.log(`Done in ${secs(started)}`);
