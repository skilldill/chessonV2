export const SITE_URL = 'https://chesson.me';

const sharedSlugs = [
  'chess-rules-for-beginners',
  'offline-tournament-bracket',
  'play-chess-online-free',
  'play-chess-with-bot',
  'play-chess-with-friends-link',
  'privacy-policy',
  'signup-consent',
  'release-notes',
  'terms-of-use',
];

export const localizedPages = [
  { ru: '/', en: '/en/' },
  ...sharedSlugs.map((slug) => ({ ru: `/${slug}/`, en: `/en/${slug}/` })),
  { ru: '/online-chess-without-registration/', en: '/en/online-chess-without-signup/' },
];

export function getPageAlternates(canonicalUrl: string) {
  const path = new URL(canonicalUrl).pathname;
  const page = localizedPages.find(({ ru, en }) => path === ru || path === en);
  if (!page) return [];

  return [
    { lang: 'ru', url: SITE_URL + page.ru },
    { lang: 'en', url: SITE_URL + page.en },
    { lang: 'x-default', url: SITE_URL + page.ru },
  ];
}
