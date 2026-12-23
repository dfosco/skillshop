# Skill gallery

An optional Astro static site for a Skillshop folder library. The gallery reads the parent directory's `skillshop-library.json` and every immediate skill in the configured `skillsDirectory` at build time. It safely renders SKILL.md and searches across names, descriptions, tags, metadata and the entire Markdown body in the browser. No service, API key or analytics is required.

## Local development

Use Node.js 22.12+ (Node 24 recommended).

```sh
cd site
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Edit `gallery.config.json` to customize the title, description and optional GitHub repository (`owner/repo`). If omitted, the title and repository are inferred from the GitHub Actions environment, Git origin, or local folder. Each skill can optionally declare `tags: [design, testing]` and `metadata.author` / `metadata.version` in YAML front matter.

## Deploy to GitHub Pages

Commit this site, the library contents and `.github/workflows/skillshop-pages.yml` to your public GitHub repository.

In the repository's **Settings → Pages**, choose **GitHub Actions** as the source if Pages is not already enabled. The workflow builds and deploys on default-branch pushes and via manual dispatch, only for public repositories. It uses GitHub's Pages origin/base path, including project sites and custom domains. No repository secrets are required. When Pages is disabled or configured for branch deployment, the workflow still tests and builds the site but skips publishing. Rerun the workflow after enabling GitHub Actions as the Pages source.

For another static host, run `npm run build` and publish `site/dist/`, setting `SITE_URL` (optional canonical origin) and `SITE_BASE` (optional deployment path; defaults to /) if needed.

All SKILL.md contents in the configured source directory are intended for public display when deployed. Review skills for confidential content before publishing. Supporting Markdown links point back to GitHub when possible; other skill assets are not copied into the generated site. The gallery never executes skill instructions or embedded raw scripts.
