// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { FRIEND_GAME_SLUGS } from './src/data/friendGame';
import { BOT_GAME_RU_SLUGS, BOT_GAME_EN_SLUGS } from './src/data/botGame';
import { getPageAlternates, localizedPages, SITE_URL } from './src/data/localizedRoutes';

const legacyEnglishSlugs = ['online-chess-without-signup', ...BOT_GAME_EN_SLUGS];
const privacySlugs = ['privacy-policy', 'signup-consent'];
const redirects = Object.fromEntries([
  ...localizedPages.map(({ ru }) => [`/ru${ru.slice(0, -1)}`, ru]),
  ...privacySlugs.flatMap(slug => ['ru', 'en'].map(lang => [`/${lang}/${slug}`, `/${slug}/`])),
  ...legacyEnglishSlugs.map((slug) => [`/${slug}`, `/en/${slug}/`]),
]);
const nonCanonicalPaths = new Set([
  ...Object.keys(redirects),
  ...[...FRIEND_GAME_SLUGS, ...BOT_GAME_RU_SLUGS].map((slug) => `/${slug}`),
  ...BOT_GAME_EN_SLUGS.map((slug) => `/en/${slug}`),
]);

export default defineConfig({
  site: SITE_URL,
  redirects,
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
  },
  integrations: [react(), sitemap({
    filter: (page) => !nonCanonicalPaths.has(new URL(page).pathname.replace(/\/$/, '')),
    serialize: (item) => ({ ...item, links: getPageAlternates(item.url) }),
  })],
  i18n: {
    locales: ['ru', 'en'],
    defaultLocale: 'ru',
  },
});
