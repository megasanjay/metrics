# Setup guide for AI agents

You are helping someone add a GitHub activity card to their README with the `megasanjay/metrics` action. Follow these steps in order. [README.md](https://github.com/megasanjay/metrics#readme) has every option and section.

## 1. Ask what they want

- **Which card?** A **profile card** shows a person's activity and goes in their profile repository, `<username>/<username>`. A **repository card** shows one repository and goes in that repository.
- **Color?** `orange` (default), `amber`, `green`, `teal`, `blue`, `purple`, `pink`, `red`, `gray`, or a hex value in quotes, such as `"#8250df"`.
- **Time zone?** A name such as `Europe/Berlin`. The default is `UTC`.
- **Profile card only: a WakaTime username?** Optional. Their WakaTime stats must be public, with the range set to **Last 7 days**.

Use the full card unless they ask for only some sections.

## 2. Check the repository

- Work in a clone of the repository the card is for. A profile repository must be public and named exactly like the username. If it doesn't exist, ask before creating it.
- If `.github/workflows/metrics.yml` already exists, read it and ask before replacing it.

## 3. Profile card only: have them add a token

A repository card needs no token, so skip this step for one.

The person must do this themselves. **Never ask them to paste the token into the chat, and never write it to a file.**

1. Open <https://github.com/settings/tokens> and select **Generate new token (classic)**.
2. Tick the `read:user` and `repo` scopes. `repo` lets the card count private contributions. Private repositories are never named.
3. In the profile repository, open **Settings → Secrets and variables → Actions** and save it as a secret named `METRICS_TOKEN`. Or run this in their own terminal and paste the token when asked:

   ```sh
   gh secret set METRICS_TOKEN --repo <username>/<username>
   ```

Wait for them to confirm. `gh secret list --repo <username>/<username>` shows whether the secret exists, without its value.

## 4. Add the workflow

Save one of these as `.github/workflows/metrics.yml`, with their color and time zone.

Profile card:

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
          color: orange
          timezone: UTC
          # wakatime_user: their-username
```

Repository card:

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
          color: orange
          timezone: UTC
          commit_message: Update repository card [skip ci]
```

## 5. Add the card to the README

Add this to the repository's `README.md` where they want the card. Keep everything else in the file. For a repository card, change `profile` to `repo` in both file names and the `alt` text to `Repository activity`.

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile-dark.svg" />
  <img alt="My GitHub activity" src="./profile-light.svg" />
</picture>
```

Don't create the SVG files yourself. The action draws and commits them.

## 6. Push and run it

1. Show them the changes, and ask before committing and pushing. The workflow must be on the default branch to run.
2. Start it from the **Actions** tab with **Run workflow**, or with `gh workflow run metrics.yml`.
3. When the run finishes, check that it succeeded and that the two SVG files were committed. Then run `git pull` to get them.

Tell them the card now updates once a day, and give them a link to the page that shows it.

## If something goes wrong

- **The workflow file can't be pushed:** their GitHub login may lack the `workflow` scope. They can add it with `gh auth refresh -s workflow`.
- **"Bad credentials":** the token is missing, mistyped or expired. Repeat step 3.
- **The action can't push the card:** check for `contents: write` in the workflow, and that branch protection allows the push.
- **A section is missing:** there was no data for it, or its request failed. The workflow log says which.
- **The old card still shows:** GitHub caches images for a few minutes.
