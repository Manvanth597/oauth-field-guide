// OAuth Field Guide — API Worker.
// Static site + seeded guides are served from ./public. This Worker handles:
//   POST /api/generate       start a live guide job (calls the n8n agent)
//   POST /api/callback       n8n reports progress / the finished guide (shared secret)
//   GET  /api/job/:id        job status for the progress UI
//   GET  /api/guides         library: seeded + agent-generated
//   GET  /api/guide/:slug    one guide

const JOB_STALE_MS = 12 * 60 * 1000;     // a job with no update for 12 min is treated as dead (writer + retries can be slow)
const CACHE_MS = 14 * 24 * 3600 * 1000;  // reuse a generated guide for 14 days
const MAX_JOBS_PER_IP_PER_HOUR = 6;
const MAX_ACTIVE_JOBS = 3;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === '/api/generate' && request.method === 'POST') return await generate(request, env, url);
      if (path === '/api/callback' && request.method === 'POST') return await callback(request, env);
      if (path.startsWith('/api/job/') && request.method === 'GET') return await getJob(env, path.slice('/api/job/'.length));
      if (path === '/api/guides' && request.method === 'GET') return await listGuides(env, request);
      if (path.startsWith('/api/guide/') && request.method === 'GET') return await getGuide(env, request, decodeURIComponent(path.slice('/api/guide/'.length)));
      if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404);
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong on our side.' }, 500);
    }
  },
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const norm = s => String(s || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[^a-z0-9]+/g, '');

async function seeds(env, request) {
  const res = await env.ASSETS.fetch(new Request(new URL('/guides/index.json', request.url)));
  return res.ok ? res.json() : [];
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function generate(request, env, url) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Send JSON: {"app": "Notion"}' }, 400); }
  const app = String(body.app || '').trim().replace(/\s+/g, ' ');
  if (app.length < 2 || app.length > 80) return json({ error: 'Enter an app name or website (2–80 characters).' }, 400);
  const key = norm(app);

  // 1. Already in the library? Send them there instead of spending credits.
  const seedList = await seeds(env, request);
  const seed = seedList.find(s => norm(s.slug) === key || norm(s.app_name) === key || (s.website && norm(s.website) === key));
  if (seed) return json({ status: 'exists', slug: seed.slug });

  if (!body.force) {
    const { results } = await env.DB.prepare(
      'SELECT slug, requested_as, app_name, created_at FROM guides WHERE created_at > ?'
    ).bind(Date.now() - CACHE_MS).all();
    const hit = results.find(g => norm(g.slug) === key || norm(g.app_name) === key || norm(g.requested_as) === key);
    if (hit) return json({ status: 'exists', slug: hit.slug });
  }

  // 2. Basic abuse limits. Every job costs real API credits.
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const now = Date.now();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM jobs WHERE ip = ? AND created_at > ?').bind(ip, now - 3600e3).first();
  if (recent.n >= MAX_JOBS_PER_IP_PER_HOUR) return json({ error: 'You have hit the hourly limit for live guides. Try again later.' }, 429);
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','running') AND updated_at > ?").bind(now - JOB_STALE_MS).first();
  if (active.n >= MAX_ACTIVE_JOBS) return json({ error: 'The agent is busy with other guides. Try again in a couple of minutes.' }, 429);

  // 3. Create the job and hand it to the n8n agent.
  const id = crypto.randomUUID();
  const events = [{ stage: 'queued', message: `Queued "${app}"`, at: now }];
  await env.DB.prepare('INSERT INTO jobs (id, app, ip, status, events, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, app, ip, 'queued', JSON.stringify(events), now, now).run();

  const origin = env.PUBLIC_ORIGIN || url.origin;
  let ok = false, detail = '';
  try {
    const res = await fetch(env.N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Agent-Secret': env.AGENT_SECRET || '' },
      body: JSON.stringify({ job_id: id, app, callback_url: `${origin}/api/callback` }),
      signal: AbortSignal.timeout(10000),
    });
    ok = res.ok;
    detail = `n8n answered ${res.status}`;
  } catch (e) {
    detail = e.name === 'TimeoutError' ? 'n8n did not answer within 10s' : 'n8n is unreachable';
  }
  if (!ok) {
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?')
      .bind('failed', `The research agent is offline right now (${detail}). The guides already in the library still work.`, Date.now(), id).run();
    return json({ status: 'failed', job_id: id, error: 'The research agent is offline right now. The guides already in the library still work.' }, 503);
  }
  return json({ status: 'started', job_id: id }, 202);
}

async function callback(request, env) {
  if (!env.CALLBACK_SECRET || !safeEqual(request.headers.get('X-Callback-Secret') || '', env.CALLBACK_SECRET)) {
    return json({ error: 'Unauthorized' }, 401);
  }
  const body = await request.json();
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(String(body.job_id || '')).first();
  if (!job) return json({ error: 'Unknown job' }, 404);
  // A finished guide is always accepted, even if the job was marked stale while the agent was still working.
  if (job.status === 'done' || (job.status === 'failed' && body.status !== 'done')) return json({ ok: true, ignored: true });

  const events = JSON.parse(job.events || '[]');
  const now = Date.now();

  if (body.status === 'failed') {
    events.push({ stage: 'failed', message: String(body.error || 'The agent failed').slice(0, 300), at: now });
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, events = ?, updated_at = ? WHERE id = ?')
      .bind('failed', String(body.error || 'The agent failed').slice(0, 300), JSON.stringify(events), now, job.id).run();
    return json({ ok: true });
  }

  if (body.status === 'done') {
    const g = body.guide;
    if (!g || typeof g !== 'object' || !g.app_name || !g.verdict || !Array.isArray(g.steps)) {
      return json({ error: 'Guide is missing app_name, verdict or steps' }, 400);
    }
    const slug = String(g.slug || g.app_name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'app';
    // Never let a generated guide overwrite a hand-checked seed.
    const seedList = await seeds(env, request);
    const finalSlug = seedList.some(s => s.slug === slug) ? `${slug}-agent` : slug;
    g.slug = finalSlug;
    await env.DB.prepare(
      `INSERT INTO guides (slug, app_name, requested_as, category, difficulty, difficulty_label, headline, json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET app_name=excluded.app_name, requested_as=excluded.requested_as, category=excluded.category,
         difficulty=excluded.difficulty, difficulty_label=excluded.difficulty_label, headline=excluded.headline, json=excluded.json, created_at=excluded.created_at`
    ).bind(finalSlug, String(g.app_name), job.app, String(g.category || ''), Number(g.verdict.difficulty) || null,
      String(g.verdict.difficulty_label || ''), String(g.verdict.headline || ''), JSON.stringify(g), now).run();
    events.push({ stage: 'done', message: 'Guide ready', at: now });
    await env.DB.prepare('UPDATE jobs SET status = ?, slug = ?, events = ?, updated_at = ? WHERE id = ?')
      .bind('done', finalSlug, JSON.stringify(events), now, job.id).run();
    return json({ ok: true, slug: finalSlug });
  }

  // Progress update.
  events.push({ stage: String(body.stage || 'working').slice(0, 40), message: String(body.message || '').slice(0, 300), at: now });
  await env.DB.prepare('UPDATE jobs SET status = ?, events = ?, updated_at = ? WHERE id = ?')
    .bind('running', JSON.stringify(events), now, job.id).run();
  return json({ ok: true });
}

async function getJob(env, id) {
  const job = await env.DB.prepare('SELECT id, app, status, events, slug, error, created_at, updated_at FROM jobs WHERE id = ?').bind(id).first();
  if (!job) return json({ error: 'Unknown job' }, 404);
  if ((job.status === 'queued' || job.status === 'running') && Date.now() - job.updated_at > JOB_STALE_MS) {
    const error = 'The agent stopped responding. Try again, or check the n8n execution log.';
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?').bind('failed', error, Date.now(), id).run();
    job.status = 'failed';
    job.error = error;
  }
  return json({ ...job, events: JSON.parse(job.events || '[]') }, 200, { 'cache-control': 'no-store' });
}

async function listGuides(env, request) {
  const seedList = (await seeds(env, request)).map(s => ({ ...s, source: 'seed' }));
  const { results } = await env.DB.prepare(
    'SELECT slug, app_name, category, difficulty, difficulty_label, headline, created_at FROM guides ORDER BY created_at DESC LIMIT 200'
  ).all();
  return json([...seedList, ...results.map(r => ({ ...r, source: 'agent' }))], 200, { 'cache-control': 'no-store' });
}

async function getGuide(env, request, slug) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return json({ error: 'Not found' }, 404);
  const seedRes = await env.ASSETS.fetch(new Request(new URL(`/guides/${slug}.json`, request.url)));
  if (seedRes.ok && (seedRes.headers.get('content-type') || '').includes('json')) {
    return new Response(seedRes.body, { headers: { 'content-type': 'application/json' } });
  }
  const row = await env.DB.prepare('SELECT json FROM guides WHERE slug = ?').bind(slug).first();
  if (!row) return json({ error: 'Not found' }, 404);
  return new Response(row.json, { headers: { 'content-type': 'application/json' } });
}
