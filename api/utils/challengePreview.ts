export type PreviewLanguage = 'ru' | 'en';
export type PreviewResult = { score: number; seconds: number; increment: number };

function plural(n: number, one: string, few: string, many: string) {
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  if (n % 10 === 1) return one;
  return n % 10 >= 2 && n % 10 <= 4 ? few : many;
}

export function previewCopy({ score, seconds, increment }: PreviewResult, language: PreviewLanguage) {
  if (language === 'en') {
    const unit = score === 1 ? 'puzzle' : 'puzzles';
    const question = score === 100 ? 'Can you match it?' : 'Can you beat it?';
    const clock = increment ? `Start with ${seconds}s and earn ${increment}s per solve.` : `You have ${seconds} seconds.`;
    return {
      title: 'A friend challenged you on ChessOn!',
      description: `Your friend solved ${score} chess ${unit}. ${clock} ${question}`,
      label: 'FRIEND’S SCORE', unit, question,
      timer: increment ? `${seconds}s + ${increment}s` : `${seconds}s`,
    };
  }
  const unit = plural(score, 'задача', 'задачи', 'задач');
  const solved = plural(score, 'шахматную задачу', 'шахматные задачи', 'шахматных задач');
  const question = score === 100 ? 'Сможешь повторить?' : 'Сможешь лучше?';
  const clock = increment
    ? `На старте ${seconds} секунд, за каждое решение +${increment} ${plural(increment, 'секунда', 'секунды', 'секунд')}.`
    : `У тебя ${seconds} секунд.`;
  return {
    title: 'Тебе бросили вызов в ChessOn!',
    description: `Твой друг решил ${score} ${solved}. ${clock} ${question}`,
    label: 'РЕЗУЛЬТАТ ДРУГА', unit, question,
    timer: increment ? `${seconds} с + ${increment} с` : `${seconds} с`,
  };
}

// Only the validated challenge id, stored numbers and fixed translations enter the HTML.
export function previewHead(id: string, language: PreviewLanguage, result: PreviewResult | null) {
  if (!result) {
    return `<title>${language === 'en' ? 'Challenge unavailable' : 'Вызов недоступен'} · ChessOn</title>`;
  }
  const { title, description } = previewCopy(result, language);
  const suffix = language === 'en' ? '?lang=en' : '';
  const url = `https://game.chesson.me/challenge/${id}${suffix}`;
  const image = `https://game.chesson.me/api/api/puzzles/timed/challenges/${id}/preview.png${suffix}`;
  return `<title>${title}</title>
    <link rel="canonical" href="${url}">
    <meta name="description" content="${description}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="ChessOn">
    <meta property="og:locale" content="${language === 'en' ? 'en_US' : 'ru_RU'}">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${description}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">
    <meta name="twitter:image:alt" content="${description}">`;
}
