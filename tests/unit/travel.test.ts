// commute-check's decisions (supabase/functions/_shared/travel.ts): the shared cache key, the
// 15-minute departure bucket in the user's zone, the daily cap of 8, which figure to believe, and the
// fallbacks. The Edge Function itself is thin glue around these.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  bucketFor,
  cacheKey,
  cell,
  errorOf,
  figureFrom,
  routeOf,
  routesRequest,
  seconds,
  lookupDeparture,
  MAX_CALLS_PER_USER_PER_DAY,
  mayCall,
  queryDeparture,
  STATIC_BUFFER,
} from '../../supabase/functions/_shared/travel.ts';

const HOME = { lat: -1.292066, lng: 36.821946 }; // Nairobi CBD
const OFFICE = { lat: -1.263, lng: 36.803 }; // Westlands

describe('the shared cache', () => {
  test('cells are coordinates rounded to 3 decimal places (about 110 m)', () => {
    assert.equal(cell(-1.292066, 36.821946), '-1.292,36.822');
    assert.equal(cell('-1.2924', '36.8215'), cell(-1.29236, 36.82151), 'two pins a few metres apart share a cell');
  });

  test('departures are bucketed to 15 minutes in the user’s own zone', () => {
    // Nairobi is UTC+3 all year: 17:37 local is 14:37 UTC, bucketed to 14:30.
    assert.equal(bucketFor('2026-12-03', '17:37', 'Africa/Nairobi').toISOString(), '2026-12-03T14:30:00.000Z');
    assert.equal(bucketFor('2026-12-03', '17:44', 'Africa/Nairobi').toISOString(), '2026-12-03T14:30:00.000Z', 'same bucket: one call');
    assert.equal(bucketFor('2026-12-03', '17:45', 'Africa/Nairobi').toISOString(), '2026-12-03T14:45:00.000Z');
  });

  test('the key is cells, mode and bucket: a second identical check hits the same row', () => {
    const b = bucketFor('2026-12-03', '08:05', 'Africa/Nairobi');
    assert.deepEqual(cacheKey(HOME, OFFICE, 'driving', b), cacheKey({ lat: -1.29209, lng: 36.82199 }, OFFICE, 'driving', bucketFor('2026-12-03', '08:10', 'Africa/Nairobi')));
    assert.notDeepEqual(cacheKey(HOME, OFFICE, 'driving', b), cacheKey(HOME, OFFICE, 'transit', b), 'mode is part of the key');
  });
});

describe('a stable key for a journey', () => {
  test('looked up at the departure the user’s own time implies, not wherever the last Google figure moved it', () => {
    // arrive 08:00, own time 30 min: always the 07:30 bucket, whether the leg now says 30 or 39 minutes
    assert.equal(lookupDeparture('08:00', 30 * 60), '07:30');
    const b = (t: string) => bucketFor('2026-12-04', t, 'Africa/Nairobi').toISOString();
    assert.notEqual(b('07:21'), b('07:30'), 'keyed on the moved departure, the re-check would miss');
    assert.equal(b(lookupDeparture('08:00', 1800)), b('07:30'));
    assert.equal(lookupDeparture('00:10', 3600), '00:00', 'never before midnight');
  });
});

describe('when Google may be asked', () => {
  test('only with traffic-aware times on, under the cap of 8, with a key', () => {
    assert.equal(MAX_CALLS_PER_USER_PER_DAY, 8);
    assert.equal(mayCall({ assistOn: false, hasKey: true, liveToday: 0 }), 'off', 'off by default: nothing is billed');
    assert.equal(mayCall({ assistOn: true, hasKey: true, liveToday: 7 }), 'go');
    assert.equal(mayCall({ assistOn: true, hasKey: true, liveToday: 8 }), 'quota', 'the ninth is refused: the user’s own time is used');
    assert.equal(mayCall({ assistOn: true, hasKey: false, liveToday: 0 }), 'no_key', 'no key: carry on with the user’s own time');
  });

  test('a departure already gone is asked about at the same time a week on (traffic is weekly; Google refuses the past)', () => {
    const b = bucketFor('2026-12-03', '17:30', 'Africa/Nairobi');
    const later = queryDeparture(b, b.getTime() + 3600_000);
    assert.equal(later.getTime() - b.getTime(), 7 * 24 * 3600_000);
    assert.equal(later.getUTCDay(), b.getUTCDay(), 'the same weekday');
    assert.equal(queryDeparture(b, b.getTime() - 3600_000).getTime(), b.getTime(), 'a future departure is asked as it is');
  });

  test('the Routes API request: traffic-aware driving at that departure, two durations only', () => {
    const r = routesRequest(HOME, OFFICE, 'driving', new Date('2026-12-10T14:30:00Z'));
    assert.equal(r.url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
    assert.equal(r.fieldMask, 'routes.duration,routes.staticDuration');
    assert.deepEqual(r.body.origin, { location: { latLng: { latitude: HOME.lat, longitude: HOME.lng } } });
    assert.equal(r.body.travelMode, 'DRIVE');
    assert.equal(r.body.routingPreference, 'TRAFFIC_AWARE');
    assert.equal(r.body.departureTime, '2026-12-10T14:30:00.000Z');
    assert.equal('routingPreference' in routesRequest(HOME, OFFICE, 'transit', new Date()).body, false, 'only road travel takes a routing preference');
  });
});

describe('which figure to believe', () => {
  test('the traffic-aware duration when Google gives one', () => {
    assert.deepEqual(figureFrom(1500, 2700), { seconds: 2700, source: 'traffic', static_s: 1500, buffer_s: null, traffic_s: 2700 });
  });

  test('otherwise the free-flow time plus a stated buffer, never the bare free-flow number', () => {
    const f = figureFrom(2000, null)!;
    assert.equal(f.source, 'static');
    assert.equal(f.buffer_s, Math.round(2000 * STATIC_BUFFER));
    assert.equal(f.seconds, 2000 + f.buffer_s!);
    assert.equal(figureFrom(600, null)!.buffer_s, 300, 'at least five minutes of buffer');
  });

  test('an answer with nothing usable is a failure, and the user’s own time stands', () => {
    assert.equal(figureFrom(null, null), null);
    assert.equal(routeOf({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Routes API has not been used in project 1 before or it is disabled.' } }), null);
    assert.equal(routeOf({ routes: [] }), null);
    assert.equal(routeOf({}), null);
    assert.deepEqual(routeOf({ routes: [{ duration: '1900s', staticDuration: '1200s' }] }), { duration: 1200, traffic: 1900 });
    assert.deepEqual([seconds('1238s'), seconds('3.5s'), seconds('12'), seconds(12)], [1238, 4, null, null]);
  });

  test('and when Google says no, the log says why', () => {
    assert.equal(
      errorOf(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Routes API has not been used in project 1 before or it is disabled.' } }),
      '403 PERMISSION_DENIED: Routes API has not been used in project 1 before or it is disabled.',
    );
    assert.equal(errorOf(502, null), '502');
  });
});
