import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';
import { repositoryInfo } from './src/lib/library.mjs';

const repository = repositoryInfo().repository;
const [owner, name] = repository?.split('/') ?? [];
const pages = process.env.GITHUB_ACTIONS === 'true' && owner && name;
const base = process.env.SITE_BASE ?? (pages && name !== `${owner}.github.io` ? `/${name}` : '/');
const site = process.env.SITE_URL || (pages ? `https://${owner}.github.io` : undefined);

export default defineConfig({
  output: 'static',
  site,
  base: base || '/',
  trailingSlash: 'always',
  integrations: [react()],
  vite: { plugins: [tailwind()] },
});
