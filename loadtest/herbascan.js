// k6 load test for the HerbaScan Docker stack. See loadtest/README.md.
// Run via loadtest/run.ps1 -Scenario smoke|read_ramp|read_const|identify|digitise|soak|users
import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Counter, Trend, Rate } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://app:8000';
const EMAIL = __ENV.USER_EMAIL || 'test@example.com';
const PASSWORD = __ENV.USER_PASSWORD || '1234';
const SCENARIO = __ENV.SCENARIO || 'smoke';
const RATE = Number(__ENV.RATE || 20); // req/s for read_const and soak read share
const VUS = Number(__ENV.VUS || 5); // peak VUs for the identify scenario
const USERS = Number(__ENV.USERS || 100); // peak concurrent users for the `users` scenario
const IDENT_PCT = Number(__ENV.IDENT_PCT || 1); // % of user actions that submit an identification
const POLL_TIMEOUT_S = Number(__ENV.POLL_TIMEOUT_S || 120);
const DIGITISE_TIMEOUT_S = Number(__ENV.DIGITISE_TIMEOUT_S || 600);
const RUN_TAG = __ENV.RUN_TAG || `k6-${Date.now()}`;

// identify always uploads the small sheet: the identification model rejects a full herbarium scan as "invalid".
// digitise/soak-digitise upload a real ~16 MB scan (git-ignored, see README) so IQC/CC/OCR see realistic pixels.
const sheet = open('/work/fixtures/sheet.jpg', 'b');
const FIXTURE = __ENV.FIXTURE || (SCENARIO === 'digitise' || SCENARIO === 'soak' ? 'scan_large.jpg' : 'sheet.jpg');
const scan = FIXTURE === 'sheet.jpg' ? sheet : open(`/work/fixtures/${FIXTURE}`, 'b');

const throttled = new Counter('throttled_429');
const redirectedReads = new Counter('redirected_reads');
const identifyE2e = new Trend('identify_e2e_ms', true);
const identifyDone = new Rate('identify_completed');
const digitiseStage = new Trend('digitise_stage_ms', true);
const digitiseIqcCc = new Rate('digitise_iqc_cc_reached');
const loginOk = new Rate('user_login_ok');

// 429 is a measured result (per-user throttle), not an error.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 429));

// ---------- scenarios ----------
const readStages = [5, 10, 20, 40, 60, 80, 100, 150, 200].map((t) => ({ target: t, duration: '1m' }));
const ramp = (exec, stages) => ({ executor: 'ramping-vus', exec, startVUs: 0, stages, gracefulRampDown: '30s' });

// users: 5 steps of 1 min ramp + 2 min hold; every request is tagged with the step's user count (lvl) so the
// summary shows latency per concurrency level.
const STEPS = 5, RAMP_MS = Number(__ENV.RAMP_S || 60) * 1000, HOLD_MS = Number(__ENV.HOLD_S || 120) * 1000;
const levelTargets = Array.from({ length: STEPS }, (_, i) => Math.round((USERS * (i + 1)) / STEPS));
const userStages = levelTargets.flatMap((t) => [
  { target: t, duration: `${RAMP_MS / 1000}s` }, { target: t, duration: `${HOLD_MS / 1000}s` },
]);
const currentLevel = () =>
  String(levelTargets[Math.min(STEPS - 1, Math.floor((Date.now() - exec.scenario.startTime) / (RAMP_MS + HOLD_MS)))]);

const SCENARIOS = {
  smoke: {
    smoke: { executor: 'per-vu-iterations', exec: 'smoke', vus: 1, iterations: 1, maxDuration: '10m' },
  },
  read_ramp: {
    read: {
      executor: 'ramping-arrival-rate', exec: 'read', startRate: 1, timeUnit: '1s',
      preAllocatedVUs: 50, maxVUs: 400, stages: readStages,
    },
  },
  read_const: {
    read: {
      executor: 'constant-arrival-rate', exec: 'read', rate: RATE, timeUnit: '1s',
      duration: __ENV.DURATION || '5m', preAllocatedVUs: 50, maxVUs: 400,
    },
  },
  identify: {
    identify: ramp('identify', [
      { target: 1, duration: '30s' }, { target: VUS, duration: '3m' }, { target: VUS, duration: '1m' },
    ]),
  },
  digitise: {
    digitise: ramp('digitise', [
      { target: 1, duration: '1m' }, { target: 3, duration: '3m' }, { target: 3, duration: '2m' },
    ]),
  },
  users: {
    users: { executor: 'ramping-vus', exec: 'users', startVUs: 0, stages: userStages, gracefulRampDown: '30s' },
  },
  soak: {
    read: {
      executor: 'constant-arrival-rate', exec: 'read', rate: Math.max(1, Math.round(RATE * 0.8)),
      timeUnit: '1s', duration: __ENV.DURATION || '30m', preAllocatedVUs: 50, maxVUs: 400,
    },
    identify: {
      executor: 'constant-vus', exec: 'identify', vus: 1, duration: __ENV.DURATION || '30m',
    },
    digitise: {
      executor: 'constant-vus', exec: 'digitise', vus: 1, duration: __ENV.DURATION || '30m',
    },
  },
};

// Starting thresholds; calibrate after the first breaking-point run (README).
const THRESHOLDS = {
  smoke: { checks: ['rate==1'] },
  read_ramp: {
    http_req_failed: [{ threshold: 'rate<0.2', abortOnFail: true, delayAbortEval: '1m' }],
    'http_req_duration{ep:species}': ['p(95)<1000'], // informational: find the first ramp step that breaks
  },
  read_const: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<800'] },
  identify: {
    'http_req_duration{ep:identify_post}': ['p(95)<2000'],
    identify_e2e_ms: ['p(95)<60000'],
    identify_completed: ['rate>0.95'],
  },
  digitise: {
    'http_req_duration{ep:digitise_post}': ['p(95)<5000'],
    digitise_iqc_cc_reached: ['rate>0.95'],
  },
  users: {
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '1m' }],
    'http_req_duration{ep:species}': ['p(95)<1000'],
    user_login_ok: ['rate>0.99'],
  },
  soak: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{ep:species}': ['p(95)<1000'],
    identify_completed: ['rate>0.95'],
    digitise_iqc_cc_reached: ['rate>0.95'],
  },
};

// Always-true thresholds just make k6 emit per-endpoint stats in the summary.
const PER_EP = {};
for (const ep of ['up', 'species', 'species_detail', 'home_data', 'stats_data', 'herbarium_sheets', 'labels']) {
  PER_EP[`http_req_duration{ep:${ep}}`] = ['max>=0'];
}

if (SCENARIO === 'users') {
  for (const t of levelTargets) PER_EP[`http_req_duration{lvl:${t}}`] = ['max>=0'];
}

export const options = {
  noCookiesReset: true, // default resets the jar every iteration, which would drop the shared session
  scenarios: SCENARIOS[SCENARIO],
  thresholds: { ...PER_EP, ...THRESHOLDS[SCENARIO], redirected_reads: ['count==0'] },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

// ---------- auth (once) ----------
// Login is throttled to 5/min/IP, so log in once and share the session with every VU.
export function setup() {
  http.get(`${BASE}/login`);
  const jar = http.cookieJar();
  const res = http.post(`${BASE}/login`, JSON.stringify({ email: EMAIL, password: PASSWORD }), {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-XSRF-TOKEN': xsrf(jar) },
    redirects: 0,
  });
  if (res.status !== 302 && res.status !== 200) {
    throw new Error(`login failed: HTTP ${res.status} ${res.body}`);
  }
  const cookies = {};
  const all = jar.cookiesForURL(BASE);
  for (const name of Object.keys(all)) cookies[name] = all[name][0];

  // Real plant ids for /species/{id}: parsed from the Inertia data-page attr.
  let plantIds = [];
  const page = http.get(`${BASE}/species?tab=species`);
  const m = page.body.match(/data-page="([^"]*)"/);
  if (m) {
    const json = m[1].replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&');
    try { plantIds = JSON.parse(json).props.species.map((s) => s.plant_id); } catch (e) { /* fall through */ }
  }
  if (plantIds.length === 0) plantIds = [1];
  return { cookies, plantIds };
}

let seeded = false;
function session(data) {
  if (seeded) return;
  const jar = http.cookieJar();
  for (const [k, v] of Object.entries(data.cookies)) jar.set(BASE, k, v);
  seeded = true;
}
function xsrf(jar) {
  const c = jar.cookiesForURL(BASE)['XSRF-TOKEN'];
  return c ? decodeURIComponent(c[0]) : '';
}
function postHeaders() {
  return { 'X-XSRF-TOKEN': xsrf(http.cookieJar()), Accept: 'application/json' };
}
function note429(res) {
  if (res.status === 429) throttled.add(1);
}

// ---------- read mix ----------
const READ_MIX = [ // [weight, ep tag, path builder]
  [20, 'up', () => '/up'],
  [25, 'species', () => '/species?tab=species'],
  [25, 'species_detail', (d) => `/species/${d.plantIds[Math.floor(Math.random() * d.plantIds.length)]}`],
  [10, 'home_data', () => '/home-data'],
  [10, 'stats_data', () => '/stats-data'],
  [5, 'herbarium_sheets', () => '/herbarium-sheets'], // ~390 KB, ~1.2 s single request
  [5, 'labels', () => '/labels'], // ~480 KB, signs URLs
];
const READ_TOTAL = READ_MIX.reduce((a, r) => a + r[0], 0);

function pickRead() {
  let n = Math.random() * READ_TOTAL;
  for (const r of READ_MIX) { if ((n -= r[0]) < 0) return r; }
  return READ_MIX[0];
}

export function read(data) {
  session(data);
  const [, ep, build] = pickRead();
  const path = build(data);
  const res = http.get(`${BASE}${path}`, { tags: { ep } });
  note429(res);
  // A bounced session redirects to /login, which returns 200: catch that by comparing the final URL.
  const redirected = res.url.replace(BASE, '') !== path;
  if (redirected) redirectedReads.add(1);
  check(res, { [`${ep} 200, no redirect`]: (r) => (r.status === 200 && !redirected) || r.status === 429 });
}

// ---------- identify ----------
function runIdentify() {
  const t0 = Date.now();
  const res = http.post(
    `${BASE}/api/identify`,
    { file: http.file(sheet, 'k6-sheet.jpg', 'image/jpeg') },
    { headers: postHeaders(), tags: { ep: 'identify_post' } },
  );
  note429(res);
  if (res.status === 429) { sleep(5); return false; }
  const ok = check(res, { 'identify 200 + request_id': (r) => r.status === 200 && !!r.json('request_id') });
  if (!ok) { identifyDone.add(false); return false; }
  const id = res.json('request_id');

  let state = 'pending';
  while ((Date.now() - t0) / 1000 < POLL_TIMEOUT_S) {
    sleep(2);
    const s = http.get(`${BASE}/api/identification-status/${id}`, { tags: { ep: 'identify_poll' } });
    if (s.status !== 200) continue;
    state = s.json('status');
    if (state === 'completed' || state === 'failed') break;
  }
  const done = state === 'completed';
  identifyDone.add(done);
  if (done) identifyE2e.add(Date.now() - t0);
  return done;
}

export function identify(data) {
  session(data);
  runIdentify();
  sleep(1);
}

// ---------- digitisation (upload -> IQC -> CC -> OCR/HerbaScan) ----------
const SETTLED = ['completed', 'failed', 'skipped'];

function runDigitise() {
  const t0 = Date.now();
  const res = http.post(
    `${BASE}/digitisation`,
    { run_name: `${RUN_TAG}-${__VU}-${__ITER}`, 'files[]': http.file(scan, 'k6-sheet.jpg', 'image/jpeg') },
    { headers: postHeaders(), tags: { ep: 'digitise_post' } },
  );
  note429(res);
  if (res.status === 429) { sleep(5); return; }
  const ok = check(res, { 'digitise 200 + job_id': (r) => r.status === 200 && !!r.json('job_id') });
  if (!ok) { digitiseIqcCc.add(false); return; }
  const jobId = res.json('job_id');

  const seen = {};
  let last = {};
  while ((Date.now() - t0) / 1000 < DIGITISE_TIMEOUT_S) {
    sleep(3);
    const s = http.get(`${BASE}/api/digitisation/jobs/${jobId}/status`, { tags: { ep: 'digitise_poll' } });
    if (s.status !== 200) continue;
    last = s.json();
    for (const stage of ['iqc_status', 'cc_status', 'ocr_status']) {
      if (!seen[stage] && SETTLED.includes(last[stage])) {
        seen[stage] = true;
        digitiseStage.add(Date.now() - t0, { stage });
      }
    }
    // OCR/HerbaScan only start after a user submits the accepted batch (publishes sheets), so stop once IQC + CC settle.
    if (last.status === 'completed' || last.status === 'failed') break;
    if (SETTLED.includes(last.iqc_status) && SETTLED.includes(last.cc_status)) {
      digitiseStage.add(Date.now() - t0, { stage: 'iqc_cc_done' });
      break;
    }
  }
  // "reached" = IQC and CC both settled without failing. OCR/HerbaScan are reported via digitise_stage_ms only.
  digitiseIqcCc.add(last.iqc_status === 'completed' && SETTLED.includes(last.cc_status) && last.cc_status !== 'failed');
}

export function digitise(data) {
  session(data);
  runDigitise();
  sleep(1);
}

// ---------- smoke ----------
export function smoke(data) {
  session(data);
  group('reads', () => {
    for (const [, ep, build] of READ_MIX) {
      const res = http.get(`${BASE}${build(data)}`, { tags: { ep } });
      check(res, { [`${ep} 200`]: (r) => r.status === 200 });
    }
  });
  group('identify', () => { check(null, { 'identify completed': () => runIdentify() }); });
}

// ---------- users: N distinct logged-in people, each with own account + session + think time ----------
// Accounts k6user1..N@loadtest.local come from loadtest/seed-users.php (run.ps1 -Scenario users does it).
// Login is throttled 5/min per IP, so each VU logs in from its own X-Forwarded-For (works because
// TRUSTED_PROXIES=*). This also makes the login (bcrypt) cost part of the ramp, as it would be for real users.
let loggedIn = false;
function userLogin() {
  http.get(`${BASE}/login`, { tags: { ep: 'login_page' } });
  const res = http.post(`${BASE}/login`, JSON.stringify({ email: `k6user${__VU}@loadtest.local`, password: '1234' }), {
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      'X-XSRF-TOKEN': xsrf(http.cookieJar()),
      'X-Forwarded-For': `10.1.${Math.floor(__VU / 250)}.${(__VU % 250) + 1}`,
    },
    redirects: 0, tags: { ep: 'login' },
  });
  note429(res);
  loggedIn = res.status === 302 || res.status === 200;
  loginOk.add(loggedIn);
}

const USER_MIX = READ_MIX.filter((r) => r[1] !== 'up'); // real people don't poll /up
const USER_TOTAL = USER_MIX.reduce((a, r) => a + r[0], 0);

export function users(data) {
  if (!loggedIn) { userLogin(); if (!loggedIn) { sleep(5); return; } }
  if (Math.random() * 100 < IDENT_PCT) {
    runIdentify();
  } else {
    let n = Math.random() * USER_TOTAL;
    const [, ep, build] = USER_MIX.find((r) => (n -= r[0]) < 0) || USER_MIX[0];
    const path = build(data);
    const res = http.get(`${BASE}${path}`, { tags: { ep, lvl: currentLevel() } });
    note429(res);
    const redirected = res.url.replace(BASE, '') !== path;
    if (redirected) { redirectedReads.add(1); loggedIn = false; } // session bounced: log in again
    check(res, { [`${ep} 200, no redirect`]: (r) => (r.status === 200 && !redirected) || r.status === 429 });
  }
  sleep(3 + Math.random() * 5); // think time, avg 5.5 s
}
