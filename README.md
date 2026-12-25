# Pinax action

Draws a [Pinax](https://github.com/pinaxma) theme and saves it to your GitHub profile README. The Pinax website creates the workflow file for you.

## What it does in your repo

- Writes pictures to `assets/pinax/`. It replaces that whole folder on each run, so don't keep your own files there.
- Updates the part of your README between `<!-- pinax:start -->` and `<!-- pinax:end -->`. The rest is never changed.
- Commits as `github-actions[bot]`, and only when something changed.

## What it sends to Pinax

- The theme name, your timezone and your tagline.
- A short-lived identity token from GitHub that says which repo is running.

Your `GITHUB_TOKEN` is never sent.

## Remove it

Delete `.github/workflows/pinax.yml`, `assets/pinax/`, and the marked part of your README.
