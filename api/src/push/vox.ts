import { parse } from 'node-html-parser';
import { CAIRO_TZ, cairoDayKey } from './cairo';

export const cinemas = {
  'city-centre-alexandria': 'City Centre Alexandria',
  'city-centre-almaza': 'City Centre Almaza',
  'mall-of-egypt': 'Mall of Egypt',
};

export function scheduleUrl(cinema: string, day: string) {
  const params = new URLSearchParams({ c: cinema, d: day.replaceAll('-', '') });
  return 'https://egy.voxcinemas.com/showtimes?' + params.toString();
}

export function cairoNow(date = new Date()) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO_TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return { day: cairoDayKey(date), time };
}

export type Session = { title: string; time: string; booking: string };

export function sessions(html: string, cinema: string, day: string) {
  const root = parse(html);
  if (
    root.querySelector('input[name=d]')?.getAttribute('value') !==
    day.replaceAll('-', '')
  ) {
    throw new Error('Unexpected VOX schedule date');
  }
  const results: Session[] = [];
  for (const article of root.querySelectorAll('article.movie-compare')) {
    const title = article.querySelector('h2')?.text.trim();
    if (!title) continue;
    for (const dates of article.querySelectorAll('.dates')) {
      const headings = dates.querySelectorAll('h3');
      if (headings.length !== 1 || headings[0].text.trim() !== cinemas[cinema])
        continue;
      for (const link of dates.querySelectorAll('a.showtime')) {
        if (link.classList.contains('unavailable')) continue;
        const booking = link.getAttribute('href') ?? '';
        if (!/^https:\/\/egy\.voxcinemas\.com\/booking\/\d+-\d+$/.test(booking))
          continue;
        const match = /^(1[0-2]|0?[1-9]):([0-5]\d)\s*(am|pm)$/i.exec(
          link.text.trim(),
        );
        if (!match) continue;
        const hour =
          (Number(match[1]) % 12) + (match[3].toLowerCase() === 'pm' ? 12 : 0);
        results.push({
          title,
          booking,
          time: String(hour).padStart(2, '0') + ':' + match[2],
        });
      }
    }
  }
  return results.sort((a, b) => a.time.localeCompare(b.time));
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function findMatch(
  shows: Session[],
  alert: { movie: string; day: string; start: string; end: string },
  now = cairoNow(),
) {
  const query = normalize(alert.movie);
  return shows.find(
    (show) =>
      query &&
      normalize(show.title).includes(query) &&
      show.time >= alert.start &&
      show.time <= alert.end &&
      (alert.day > now.day || (alert.day === now.day && show.time > now.time)),
  );
}
