# Profile Metrics Card

A GitHub Action that draws your GitHub activity as an SVG card for your profile README, in light and dark versions. It can also draw a [card for a single repository](#repository-card).

**Inspired by [lowlighter/metrics](https://github.com/lowlighter/metrics).** This is a separate, much smaller project with one fixed layout.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile-dark.svg">
  <img alt="Example card, showing GitHub activity for megasanjay" src="./profile-light.svg">
</picture>

The card shows your contribution calendar and streaks, working hours, languages, busiest repositories, achievements, stars, recent activity, sponsorships and followers. Sections with no data are left off.

## Setup

**Using an AI coding agent?** Paste this into it, and it will do most of the setup for you:

```text
Set up a GitHub activity card for me by following https://raw.githubusercontent.com/megasanjay/metrics/main/agent-setup.md
```

To do it yourself, follow the steps below. They are for a profile card. For a single repository, see [Repository card](#repository-card).

You need a [profile repository](https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-github-profile/customizing-your-profile/managing-your-profile-readme): a public repository with the same name as your username.

### 1. Create a token

1. Open [Personal access tokens (classic)](https://github.com/settings/tokens) and select **Generate new token (classic)**.
2. Tick the `read:user` and `repo` scopes. `repo` lets the card count your private contributions. Only totals are shown, and private repositories are never named.
3. In your profile repository, open **Settings → Secrets and variables → Actions** and save the token as a secret named `METRICS_TOKEN`.

### 2. Add the workflow

Save this as `.github/workflows/metrics.yml` in your profile repository:

```yaml
name: Profile card
on:
  schedule: [{ cron: "17 8 * * *" }] # once a day, in UTC
  workflow_dispatch:

permissions:
  contents: write

jobs:
  card:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: megasanjay/metrics@v1
        with:
          token: ${{ secrets.METRICS_TOKEN }}
          color: purple
          timezone: Europe/Berlin
```

### 3. Show the card

Add this to your profile `README.md`:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile-dark.svg" />
  <img alt="My GitHub activity" src="./profile-light.svg" />
</picture>
```

Then open the **Actions** tab, select **Profile card**, and select **Run workflow**. The action commits the two SVG files, and checks again on every run. It skips the commit when only the date has changed, so "Updated" is the last day the card changed. Ages such as "2 days ago" do count as a change.

## Options

| Input              | Default                         | What it does                                                                                                                      |
| ------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `token`            | required                        | The token from step 1                                                                                                             |
| `user`             | repository owner                | Whose card to draw                                                                                                                |
| `repo`             | empty                           | Draw a card for this repository, written `owner/name`, instead of for a user. See [Repository card](#repository-card)             |
| `color`            | `orange`                        | A preset or a hex value. See [Color](#color)                                                                                      |
| `sections`         | `all`                           | Which parts to draw. See [Sections](#sections)                                                                                    |
| `filename`         | `profile`                       | Start of the file names: `profile` gives `profile-light.svg` and `profile-dark.svg`                                               |
| `timezone`         | `UTC`                           | [Time zone name](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) for the working hours chart and the "Updated" date |
| `top_repos_period` | `week`                          | Period for "Most commits": `week` or `year`. A week with no public commits shows the year                                         |
| `wakatime_user`    | empty                           | Your WakaTime username, to show editor time. See [WakaTime](#wakatime)                                                            |
| `output_dir`       | `.`                             | Folder for the SVG files                                                                                                          |
| `commit`           | `true`                          | Set to `false` to write the files without committing and pushing them                                                             |
| `commit_message`   | `Update profile card [skip ci]` | Message for the commit                                                                                                            |

### Color

Use one of the presets: `orange`, `amber`, `green`, `teal`, `blue`, `purple`, `pink`, `red` or `gray`. Or give any hex value, in quotes because YAML treats `#` as a comment:

```yaml
color: "#8250df"
```

The calendar, charts and achievements use shades of that color. It is lightened or darkened where needed to stay readable in both themes. Languages keep their GitHub colors.

### Sections

By default you get the full card. To show just one part on your profile, name it:

```yaml
sections: calendar
```

For a few parts in one card, list them in the order you want, such as `calendar, languages`.

| Section        | What it shows                                                      |
| -------------- | ------------------------------------------------------------------ |
| `totals`       | Commits, pull requests, reviews and other counts                   |
| `calendar`     | The last twelve months, with streaks                               |
| `hours`        | When you work                                                      |
| `languages`    | Languages and the repositories with the most commits, side by side |
| `achievements` | Achievements                                                       |
| `starred`      | Repositories you starred recently                                  |
| `stargazers`   | New stars on your repositories                                     |
| `activity`     | Recent public activity                                             |
| `sponsors`     | Who you sponsor                                                    |
| `followers`    | Your followers' avatars                                            |

For several separate cards, use the action once per card and give each a different `filename`:

```yaml
- uses: megasanjay/metrics@v1
  with:
    token: ${{ secrets.METRICS_TOKEN }}
    sections: calendar
    filename: calendar
- uses: megasanjay/metrics@v1
  with:
    token: ${{ secrets.METRICS_TOKEN }}
    sections: languages
    filename: languages
```

Then use those names in your README, such as `./calendar-light.svg` and `./calendar-dark.svg`.

### WakaTime

In your [WakaTime profile settings](https://wakatime.com/settings/profile), make your stats public and set the public range to **Last 7 days**. Then set `wakatime_user`. No API key is needed.

## Repository card

The action can also draw a card for one repository, to show in that repository's own README:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./repo-dark.svg">
  <img alt="Example repository card, showing activity in megasanjay/vue3-marquee" src="./repo-light.svg">
</picture>

You don't need to create a token. The one GitHub gives every workflow is enough to read the repository it runs in, and any public one. Save this as `.github/workflows/metrics.yml` in the repository:

```yaml
name: Repository card
on:
  schedule: [{ cron: "17 8 * * *" }] # once a day, in UTC
  workflow_dispatch:

permissions:
  contents: write
  issues: read
  pull-requests: read

jobs:
  card:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: megasanjay/metrics@v1
        with:
          token: ${{ github.token }}
          repo: ${{ github.repository }}
          filename: repo
          commit_message: Update repository card [skip ci]
```

Add this to the repository's `README.md`, then run the workflow once from the **Actions** tab:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./repo-dark.svg" />
  <img alt="Repository activity" src="./repo-light.svg" />
</picture>
```

The `color`, `timezone`, `output_dir` and `commit` options work the same way as for a profile. `user`, `top_repos_period` and `wakatime_user` have no effect. `sections` takes these names instead:

| Section     | What it shows                                                      |
| ----------- | ------------------------------------------------------------------ |
| `about`     | The repository's name and description                              |
| `totals`    | Stars, forks, commits, contributors, releases, issues and PRs      |
| `calendar`  | Commits to the default branch over the last twelve months          |
| `stars`     | Star history: the running total since the first star               |
| `languages` | Languages and the contributors with the most commits, side by side |
| `releases`  | The latest releases                                                |
| `merged`    | Pull requests merged recently                                      |

The star history counts people who still star the repository. GitHub lists only the first 40,000 stars, so past that the line runs straight to today's total.

Bots are left out of the contributors and merged pull requests, but their commits count in the totals and calendar. The commits this action makes to update the card are not counted.

## Troubleshooting

- **"Bad credentials"**: the token is missing, mistyped or expired. Create a new one and update the secret.
- **The push fails**: check that the workflow has `permissions: contents: write`, and that branch protection allows the push.
- **Private contributions are missing**: check that the token has the `repo` scope, and turn on **Include private contributions on my profile** in your GitHub profile settings.
- **A section is missing**: there was no data for it, or its request failed. The workflow log says which.
- **The old card still shows**: GitHub caches images for a few minutes.

## Development

You need [mise](https://mise.jdx.dev), or Node 26 and pnpm 12.

```sh
mise install
pnpm install
METRICS_TOKEN=ghp_... pnpm render your-username --color blue
```

For a repository card, give `owner/name` instead of a username. Public repositories work without a token, up to GitHub's hourly limit, but the star history is left off:

```sh
pnpm render megasanjay/vue3-marquee
```

To see every preset at once, in light and dark, run this and open `preview/index.html`:

```sh
METRICS_TOKEN=ghp_... pnpm dev your-username
```

Give `owner/name` to see repository cards. The page shows both kinds once you have run it for each.

Add `--color "#8250df"` to include your own color, or `--sections` to look at only some parts. Git ignores the `preview/` folder.

Fetched data is cached in `.cache/` for 6 hours, so you can try colors and layout changes without calling the APIs again. The cache is not used in CI.

| Option              | What it does                                                       |
| ------------------- | ------------------------------------------------------------------ |
| `--color <color>`   | Same as the `color` input                                          |
| `--sections <list>` | Same as the `sections` input                                       |
| `--name <name>`     | Same as the `filename` input                                       |
| `--fresh`           | Ignore the cache and fetch again. Needed after changing `TIMEZONE` |
| `--out <folder>`    | Write the SVG files to another folder                              |
| `--save <file>`     | Save the fetched data. Git ignores names ending in `.data.json`    |
| `--sample <file>`   | Draw from saved data, with no token                                |

`TIMEZONE`, `TOP_REPOS_PERIOD` and `WAKATIME_USER` are read from the environment. `pnpm typecheck` checks the types.

### Releasing

1. Push the changes to `main`.
2. [Create a release](https://github.com/megasanjay/metrics/releases/new) with a new tag on `main`, such as `v1.1.0`, and keep **Publish this Action to the GitHub Marketplace** ticked. The `description` in `action.yml` must be under 125 characters.
3. Move the `v1` tag to the new release. Workflows that use `megasanjay/metrics@v1` don't get the update until you do:

   ```sh
   git fetch origin tag v1.1.0
   git tag -f v1 v1.1.0
   git push -f origin v1
   ```

For a change that breaks existing workflows, release `v2.0.0` instead. Create a `v2` tag, leave `v1` where it is, and update the `@v1` examples in this README and in `agent-setup.md`.

## Credits

[lowlighter/metrics](https://github.com/lowlighter/metrics) inspired this project, and the main achievements use the titles and thresholds from its achievements plugin. Each card links to this project in its footer, and credits both in a comment inside the SVG file. Please leave those in.

## License

[MIT](LICENSE)
