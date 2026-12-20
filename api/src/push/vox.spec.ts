import { findMatch, sessions } from './vox';
import { loadSchedule, voxNotification, VoxService } from './vox.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';

const cinema = 'mall-of-egypt';
const day = '2099-01-01';
const booking = 'https://egy.voxcinemas.com/booking/0028-12345';
const html = `<input name="d" value="20990101">
<article class="movie-compare"><h2>Dune: Part Three</h2>
<div class="dates"><h3>Mall of Egypt</h3>
<a class="action showtime" href="${booking}">12:15pm </a>
<span class="action showtime unavailable">6:30pm</span>
<a class="action showtime unavailable" href="${booking}">6:30pm</a>
<a class="action showtime" href="https://example.org">6:30pm</a>
<a class="action showtime" href="${booking}">7:00pm</a>
</div></article>`;
const alert = { cinema, day, movie: 'dune part', start: '19:00', end: '19:00' };
const shows = sessions(html, cinema, day);

describe('VOX alerts', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  it('accepts only bookable sessions at the requested cinema and date', () => {
    expect(shows.map((s) => s.time)).toEqual(['12:15', '19:00']);
    expect(sessions(html, 'city-centre-almaza', day)).toEqual([]);
    expect(() => sessions(html, cinema, '2099-01-02')).toThrow();
  });
  it('matches the title and inclusive time range, skipping past sessions', () => {
    const now = { day, time: '13:00' };
    expect(findMatch(shows, alert, now)?.booking).toBe(booking);
    expect(findMatch(shows, { ...alert, start: '12:15' }, now)?.time).toBe(
      '19:00',
    );
    expect(findMatch(shows, { ...alert, movie: 'other' }, now)).toBeUndefined();
    expect(
      findMatch(shows, { ...alert, start: '18:00', end: '18:59' }, now),
    ).toBeUndefined();
    expect(findMatch(shows, alert, { day, time: '19:00' })).toBeUndefined();
  });
  it('selects the first remaining session for a whole-day alert', () => {
    const allDay = { ...alert, start: '00:00', end: '23:59' };
    expect(findMatch(shows, allDay, { day, time: '08:00' })?.time).toBe(
      '12:15',
    );
    expect(findMatch(shows, allDay, { day, time: '13:00' })?.time).toBe(
      '19:00',
    );
    expect(findMatch(shows, allDay, { day, time: '20:00' })).toBeUndefined();
  });
  it('shares a schedule, respects claims and releases failed pushes for retry', async () => {
    const fetchPage = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(html));
    const updateMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValue({ count: 1 });
    const findMany = jest.fn().mockResolvedValue(
      ['one', 'two'].map((id) => ({
        ...alert,
        id,
        userId: id,
        user: { locale: 'en', name: 'Kareem Example' },
      })),
    );
    const deliverToUser = jest.fn().mockResolvedValue(false);
    const service = new VoxService(
      { voxAlert: { findMany, updateMany } } as unknown as PrismaService,
      { deliverToUser } as unknown as PushService,
    );
    await service.sweep();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(deliverToUser).toHaveBeenCalledTimes(1);
    expect(deliverToUser).toHaveBeenCalledWith(
      'two',
      expect.objectContaining({
        kind: 'VOX',
        title: 'Kareem, I got you bro 🍿🤝',
        body: 'Dune: Part Three\nThu, Jan 1',
        url: 'https://egy.voxcinemas.com/showtimes?c=mall-of-egypt&d=20990101',
      }),
    );
    expect(updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { claimedAt: null } }),
    );
  });
});

describe('private VOX worker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  const worker = 'http://vox-worker.railway.internal:8080';
  it('sends only cinema and day with worker authentication', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json(shows));
    await expect(loadSchedule(cinema, day, worker, 'secret')).resolves.toEqual(
      shows,
    );
    expect(request).toHaveBeenCalledWith(
      worker + '/sessions?cinema=mall-of-egypt&day=2099-01-01',
      expect.objectContaining({
        headers: { Authorization: 'Bearer secret' },
        redirect: 'error',
      }),
    );
  });
  it('retries a cold connection once within the original deadline', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(Response.json(shows));
    await expect(loadSchedule(cinema, day, worker, 'secret')).resolves.toEqual(
      shows,
    );
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][1]?.signal).toBe(
      request.mock.calls[0][1]?.signal,
    );
  });
  it('rejects unsafe booking links and worker failures', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        Response.json([{ ...shows[0], booking: 'https://example.org' }]),
      )
      .mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(loadSchedule(cinema, day, worker, 'secret')).rejects.toThrow(
      'Invalid',
    );
    await expect(loadSchedule(cinema, day, worker, 'secret')).rejects.toThrow(
      '502',
    );
  });
});

it('uses the Arabic first name and shows the matched movie and date without a time', () => {
  const message = voxNotification(
    {
      ...alert,
      day: '2026-12-21',
      user: { name: 'Kareem Example', nameAr: 'كريم أحمد', locale: 'ar' },
    },
    'Avengers: Doomsday',
  );
  expect(message.title).toBe('يا كريم، أنا معاك يا برو 🍿🤝');
  expect(message.body).toBe('Avengers: Doomsday\nالاثنين، ٢١ ديسمبر');
  expect(message.url).toBe(
    'https://egy.voxcinemas.com/showtimes?c=mall-of-egypt&d=20261221',
  );
});
