import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { mockServer, ok } from '@/test-utils/server';

const body = {
  title: 't',
  description: null,
  placeName: 'p',
  startsAt: '2026-12-05T19:30:00+09:00',
  endsAt: '2026-12-05T21:30:00+09:00',
  capacity: 12,
  lateCancelHours: 24,
  participantsVisible: true,
};

it('calls the meetup endpoints', async () => {
  // given
  const server = mockServer({
    '/meetups?from=2026-12-01&to=2026-12-31': ok([]),
    '/meetups/1': ok({}),
    '/meetups/1/applications': ok([]),
    'POST /meetups': ok({}),
    'PUT /meetups/1': ok({}),
    'POST /meetups/1/cancel': ok({}),
    'POST /meetups/1/copy': ok({}),
    'POST /meetup-applications/2/remove': ok(null),
    'POST /meetup-applications/2/penalties': ok({}),
    'PUT /attendances/3': ok({}),
    'PUT /meetups/1/attendances': ok([]),
  });

  // when
  await adminMeetupApi.list('2026-12-01', '2026-12-31');
  await adminMeetupApi.get(1);
  await adminMeetupApi.applications(1);
  await adminMeetupApi.create(body);
  await adminMeetupApi.update(1, body);
  await adminMeetupApi.cancel(1);
  await adminMeetupApi.copy(1, { startsAt: body.startsAt, endsAt: body.endsAt });
  await adminMeetupApi.remove(2);
  await adminMeetupApi.recordLateCancel(2);
  await adminMeetupApi.correct(3, 'NO_SHOW');
  await adminMeetupApi.correctMany(1, [3, 4], 'EXCUSED');

  // then
  expect(server.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    'GET /meetups?from=2026-12-01&to=2026-12-31',
    'GET /meetups/1',
    'GET /meetups/1/applications',
    'POST /meetups',
    'PUT /meetups/1',
    'POST /meetups/1/cancel',
    'POST /meetups/1/copy',
    'POST /meetup-applications/2/remove',
    'POST /meetup-applications/2/penalties',
    'PUT /attendances/3',
    'PUT /meetups/1/attendances',
  ]);
  expect(server.calls[10].body).toEqual({ attendanceIds: [3, 4], result: 'EXCUSED' });
});
