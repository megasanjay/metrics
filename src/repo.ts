import { plain } from "./starred.ts";
import type { Day, RepoData } from "./types.ts";

const API = "https://api.github.com";
/** GitHub works out commit statistics in the background, answering 202 until they are ready. */
const STATS_TRIES = 12;
const STATS_WAIT_MS = 5_000;
/** Pages of 100 stars to read. Repositories with more pages are sampled evenly. */
const STAR_PAGES = 30;
/** Points kept for the star history line, plenty for its width. */
const STAR_POINTS = 150;
/** Pages of 100 commits to look through for the card's own: years of daily updates. */
const OWN_COMMIT_PAGES = 10;
const RELEASES = 4;
const MERGED = 5;

/** Logs one fetch: see step in index.ts. */
type Step = <T>(label: string, work: Promise<T>, summary: (value: NonNullable<T>) => string) => Promise<T>;

interface User {
  login: string;
  type: string;
}

// Some bots, like renovate-bot, run on ordinary accounts.
const isBot = (user: User) => user.type === "Bot" || /(\[bot\]|-bot)$/i.test(user.login);

/**
 * Everything on the repository card. This uses the REST API alone, so the token GitHub gives every
 * workflow is enough. Public repositories can be read with no token at all, apart from the star history.
 */
export async function fetchRepo(
  token: string | undefined,
  fullName: string,
  /** Where the card is saved in the repository, to leave out the commits that update it. */
  cardPath: string,
  step: Step,
): Promise<RepoData> {
  const get = async (path: string, accept = "application/vnd.github+json"): Promise<Response> => {
    const res = await fetch(`${API}${path}`, {
      headers: { accept, ...(token ? { authorization: `bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${path}`);
    return res;
  };
  const json = async <T>(path: string) => (await (await get(path)).json()) as T;
  /** The length of a list, read from the number of its last page at one item a page. */
  const count = async (path: string): Promise<number> => {
    const res = await get(`${path}${path.includes("?") ? "&" : "?"}per_page=1`);
    const last = /[?&]page=(\d+)[^>]*>; rel="last"/.exec(res.headers.get("link") ?? "")?.[1];
    return last ? Number(last) : ((await res.json()) as unknown[]).length;
  };
  /** A failure only drops its own section, not the card. */
  const optional = <T>(label: string, work: Promise<T>): Promise<T | null> =>
    work.catch((err: Error) => {
      console.warn(`${label}: ${err.message}, leaving it off the card`);
      return null;
    });

  const base = `/repos/${fullName}`;
  const search = async (query: string) =>
    (await json<{ total_count: number }>(`/search/issues?per_page=1&q=${encodeURIComponent(`repo:${fullName} ${query}`)}`))
      .total_count;

  const totals = async () => {
    const repo = await json<{
      full_name: string;
      description: string | null;
      default_branch: string;
      stargazers_count: number;
      forks_count: number;
      open_issues_count: number;
    }>(base);
    const [commits, openPrs, mergedPrs, releaseCount, languages] = await Promise.all([
      count(`${base}/commits`),
      count(`${base}/pulls?state=open`),
      search("is:pr is:merged"),
      count(`${base}/releases`),
      json<Record<string, number>>(`${base}/languages`),
    ]);
    return {
      fullName: repo.full_name,
      description: plain(repo.description ?? ""),
      branch: repo.default_branch,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      // GitHub counts open pull requests as issues here.
      openIssues: Math.max(repo.open_issues_count - openPrs, 0),
      openPrs,
      mergedPrs,
      commits,
      releaseCount,
      languages,
    };
  };

  /**
   * The commits this action made to update the card, by day. They aren't activity, and if they
   * counted, each update would change the card and so cause the next one.
   */
  const findOwnCommits = async (): Promise<Map<string, number>> => {
    const byDay = new Map<string, number>();
    for (let page = 1; page <= OWN_COMMIT_PAGES; page++) {
      const found = await json<{ commit: { author: { name: string; date: string } | null } }[]>(
        `${base}/commits?path=${encodeURIComponent(cardPath)}&per_page=100&page=${page}`,
      );
      for (const { commit } of found) {
        if (commit.author?.name !== "github-actions[bot]") continue;
        const day = commit.author.date.slice(0, 10);
        byDay.set(day, (byDay.get(day) ?? 0) + 1);
      }
      if (found.length < 100) break;
    }
    return byDay;
  };
  const ownCommits = optional("The card's own commits", findOwnCommits()).then((own) => own ?? new Map<string, number>());

  const calendar = async (): Promise<Day[]> => {
    for (let i = 0; i < STATS_TRIES; i++) {
      const res = await get(`${base}/stats/commit_activity`);
      if (res.status === 200) {
        const weeks = (await res.json()) as { week: number; days: number[] }[];
        if (weeks.length) return toDays(weeks, await ownCommits);
      }
      await new Promise((done) => setTimeout(done, STATS_WAIT_MS));
    }
    throw new Error("GitHub is still working out the commit statistics");
  };

  const starHistory = async () => {
    if (!token) throw new Error("GitHub only lists stars when given a token");
    const page = async (n: number) => {
      const res = await get(`${base}/stargazers?per_page=100&page=${n}`, "application/vnd.github.star+json");
      return { res, stars: (await res.json()) as { starred_at: string }[] };
    };
    const first = await page(1);
    // Oldest first. GitHub stops at page 400, so past 40,000 stars the line runs straight to today's total.
    const last = Number(/[?&]page=(\d+)[^>]*>; rel="last"/.exec(first.res.headers.get("link") ?? "")?.[1] ?? 1);
    const wanted = Math.min(last, STAR_PAGES);
    const numbers = Array.from({ length: wanted }, (_, i) => (wanted === 1 ? 1 : 1 + Math.round((i * (last - 1)) / (wanted - 1))));
    const pages = await Promise.all(
      numbers.map(async (n) => ({ n, stars: n === 1 ? first.stars : (await page(n)).stars })),
    );
    const points = pages.flatMap(({ n, stars }) => stars.map((s, i) => ({ at: s.starred_at, stars: (n - 1) * 100 + i + 1 })));
    const every = Math.ceil(points.length / STAR_POINTS);
    return points.filter((_, i) => i % every === 0 || i === points.length - 1);
  };

  const contributors = async () => {
    const all: (User & { contributions: number })[] = [];
    // GitHub names 500 contributors at most.
    for (let page = 1; page <= 5; page++) {
      const found = await json<typeof all>(`${base}/contributors?per_page=100&page=${page}`);
      all.push(...found);
      if (found.length < 100) break;
    }
    return {
      people: all.filter((c) => !isBot(c)).map((c) => ({ login: c.login, commits: c.contributions })),
      more: all.length >= 500,
    };
  };

  const releases = async () =>
    (
      await json<{ name: string | null; tag_name: string; draft: boolean; prerelease: boolean; published_at: string }[]>(
        `${base}/releases?per_page=${RELEASES + 5}`, // a few extra, as drafts are dropped
      )
    )
      .filter((r) => !r.draft)
      .slice(0, RELEASES)
      .map((r) => ({
        name: plain(r.name || "") || r.tag_name,
        tag: r.tag_name,
        prerelease: r.prerelease,
        at: r.published_at,
      }));

  const merged = async () =>
    (
      await json<{ number: number; title: string; user: User | null; merged_at: string | null }[]>(
        `${base}/pulls?state=closed&sort=updated&direction=desc&per_page=100`,
      )
    )
      .filter((p) => p.merged_at && p.user && !isBot(p.user))
      .map((p) => ({ number: p.number, title: plain(p.title), author: p.user!.login, at: p.merged_at! }))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, MERGED);

  const [card, days, stars, people, releaseList, mergedList] = await Promise.all([
    step("repository totals", totals(), (r) => `${r.stars} stars, ${r.commits} commits on ${r.branch}`),
    step("commit calendar", optional("Calendar", calendar()), (d) => `${d.reduce((n, x) => n + x.count, 0)} commits this year`),
    step("star history", optional("Star history", starHistory()), (s) => `${s.length} points`),
    step("contributors", optional("Contributors", contributors()), (c) => `${c.people.length} people`),
    step("releases", optional("Releases", releases()), (r) => r.map((x) => x.name).join(", ") || "none"),
    step("merged pull requests", optional("Merged pull requests", merged()), (m) => `${m.length} by people`),
  ]);
  const own = [...(await ownCommits).values()].reduce((sum, n) => sum + n, 0);
  return {
    ...card,
    commits: card.commits - own,
    calendar: days,
    starHistory: stars?.length ? [...stars, { at: new Date().toISOString(), stars: card.stars }] : null,
    contributors: people && people.people,
    moreContributors: people?.more ?? false,
    releases: releaseList,
    merged: mergedList,
  };
}

/** GitHub's weeks of daily counts as single days up to today, with levels split at the quartiles of the active days. */
function toDays(weeks: { week: number; days: number[] }[], own: Map<string, number>): Day[] {
  const today = new Date().toISOString().slice(0, 10);
  const days = weeks
    .flatMap((w) => w.days.map((count, i) => ({ date: new Date((w.week + i * 86_400) * 1000).toISOString().slice(0, 10), count })))
    .filter((d) => d.date <= today)
    .map((d) => ({ ...d, count: Math.max(d.count - (own.get(d.date) ?? 0), 0) }));
  const active = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const quartile = (q: number) => active[Math.floor(q * (active.length - 1))]!;
  return days.map((d) => ({
    ...d,
    level: d.count ? 1 + [0.25, 0.5, 0.75].filter((q) => d.count > quartile(q)).length : 0,
  }));
}
