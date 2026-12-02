// OAuth Field Guide — frontend. No framework; every string from a guide is escaped.
const app = document.getElementById('app');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);
const list = v => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined && x !== '') : []);

const STAGES = [
  ['queued', 'Queued'],
  ['researching', 'Searching for the developer docs'],
  ['reading_docs', 'Reading the official pages'],
  ['probing', 'Testing the live OAuth endpoints'],
  ['writing', 'Writing the guide'],
  ['verifying', 'Fact-checking claims against sources'],
  ['done', 'Guide ready'],
];
const EVIDENCE = {
  tested: ['Tested', 'The agent made a real request and saw this.'],
  sourced: ['Sourced', 'Stated in a source the agent read. Click to open it.'],
  inferred: ['Inferred', 'A reasoned conclusion that no source states directly.'],
  unknown: ['Unknown', 'Not established yet. Check before you rely on it.'],
};
const PHASES = { create: 'Create the app', configure: 'Configure it', approve: 'Get approved', connect: 'Connect users' };

// ---------- routing ----------
function route() {
  const p = location.pathname;
  const m = p.match(/^\/guide\/([a-z0-9-]+)\/?$/);
  if (m) return renderGuide(m[1]);
  renderHome();
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin) return;
  e.preventDefault();
  history.pushState({}, '', url.pathname + url.hash);
  route();
  if (url.hash) document.querySelector(url.hash)?.scrollIntoView();
  else window.scrollTo(0, 0);
});
window.addEventListener('popstate', route);

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

// ---------- shared bits ----------
function meter(d, label, cls = '') {
  const n = Math.max(0, Math.min(5, Number(d) || 0));
  if (!n) return `<span class="meter ${cls}">${esc(label || 'Not rated')}</span>`;
  return `<span class="meter d${n} ${cls}" title="Difficulty ${n} of 5"><span class="pips">${[1, 2, 3, 4, 5].map(i => `<span class="pip ${i <= n ? 'on' : ''}"></span>`).join('')}</span>${esc(label || '')}</span>`;
}

function evBadge(ev, sources) {
  if (!ev || !EVIDENCE[ev.status]) return '';
  const [label] = EVIDENCE[ev.status];
  const note = [ev.probe ? `Probe: ${ev.probe}` : '', ev.note || ''].filter(Boolean).join(' — ');
  if (ev.status === 'sourced' && ev.source) {
    const s = sources[ev.source];
    const href = s && safeUrl(s.url);
    const title = `${s ? s.title : ev.source}${note ? ' — ' + note : ''}`;
    if (href) return `<a class="ev sourced" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}">${label} · ${esc(ev.source)}</a>`;
  }
  return `<span class="ev ${ev.status}" title="${esc(note || EVIDENCE[ev.status][1])}" tabindex="0">${label}</span>`;
}
const evNote = ev => (ev && ev.note && ev.status !== 'sourced' ? `<span class="ev-note">${esc(ev.note)}</span>` : (ev && ev.note && ev.check === 'partial' ? `<span class="ev-note">${esc(ev.note)}</span>` : ''));

// A value the fact-check contradicted or couldn't find in its source must not look authoritative.
const disputed = ev => !!ev && (ev.check === 'contradicted' || ev.check === 'unsupported' || ev.status === 'unknown');
const disputedNote = ev => (disputed(ev) ? `<span class="dispute-flag">${ev.check === 'contradicted' ? 'Disputed by the fact-check' : 'Not confirmed by a source'}</span>` : '');

// ---------- home ----------
let library = [];
async function renderHome() {
  document.title = 'OAuth Field Guide — how long until your agent can connect?';
  app.innerHTML = `
    <section class="hero">
      <h1>How long until your agent can connect to an app?</h1>
      <p>Before your users can connect an app, you need an OAuth app with that provider, and sometimes the provider has to approve it. Each guide covers the setup steps, how long approval takes, what can block you, and which parts an agent can do for you. Every claim says how we know it.</p>
    </section>
    <form class="ask" id="ask" autocomplete="off">
      <label for="q" class="sr-only" style="position:absolute;left:-9999px">App name or website</label>
      <input id="q" name="q" placeholder="Type an app or website, e.g. Notion, hubspot.com" maxlength="80" aria-describedby="qhint">
      <button class="btn" id="go" type="submit">Get the guide</button>
    </form>
    <p class="hint" id="qhint">If it's not in the library, an agent researches it live (about 1–3 minutes).</p>
    <p class="err" id="qerr" role="alert" hidden></p>
    <div id="job"></div>
    <h2 class="section-title">Library</h2>
    <div class="grid" id="lib"><p class="empty">Loading…</p></div>
    <h2 class="section-title" id="how">How to read a guide</h2>
    <div class="legend">
      ${Object.entries(EVIDENCE).map(([k, [l, d]]) => `<div><span class="ev ${k}">${l}</span><br>${esc(d)}</div>`).join('')}
    </div>`;

  const form = document.getElementById('ask');
  const q = document.getElementById('q');
  q.addEventListener('input', () => { document.getElementById('qerr').hidden = true; paintLibrary(q.value); });
  form.addEventListener('submit', e => { e.preventDefault(); submit(q.value); });

  try {
    const res = await fetch('/api/guides');
    library = res.ok ? await res.json() : [];
  } catch { library = []; }
  paintLibrary('');
  const pending = sessionStorage.getItem('pendingJob');
  if (pending) watchJob(pending);
}

function paintLibrary(filter) {
  const el = document.getElementById('lib');
  if (!el) return;
  const f = filter.trim().toLowerCase();
  const items = library.filter(g => !f || `${g.app_name} ${g.slug} ${g.category || ''}`.toLowerCase().includes(f));
  if (!items.length) {
    el.innerHTML = `<p class="empty">${f ? `No "${esc(filter)}" in the library yet. Press Get the guide and the agent will research it.` : 'No guides yet.'}</p>`;
    return;
  }
  el.innerHTML = items.map(g => `
    <a class="card" href="/guide/${esc(g.slug)}" data-link>
      <div class="row"><h3>${esc(g.app_name)}</h3>${meter(g.difficulty, g.difficulty_label)}</div>
      <p>${esc(g.headline || '')}</p>
      <div class="row"><span class="tag">${esc(g.category || '')}</span><span class="tag">${g.source === 'seed' ? 'Hand-checked' : 'Agent · ' + esc(new Date(g.created_at).toLocaleDateString())}</span></div>
    </a>`).join('');
}

async function submit(value) {
  const err = document.getElementById('qerr');
  const v = value.trim();
  if (v.length < 2) { err.textContent = 'Enter an app name or website first.'; err.hidden = false; return; }
  const btn = document.getElementById('go');
  btn.disabled = true;
  try {
    const res = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: v }) });
    const data = await res.json().catch(() => ({}));
    if (data.status === 'exists') { history.pushState({}, '', `/guide/${data.slug}`); return route(); }
    if (!res.ok || !data.job_id) { err.textContent = data.error || 'Could not start the agent.'; err.hidden = false; return; }
    sessionStorage.setItem('pendingJob', data.job_id);
    watchJob(data.job_id);
  } catch {
    err.textContent = 'Network error. Check your connection and try again.';
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

async function watchJob(id) {
  const box = document.getElementById('job');
  if (!box) return;
  const started = Date.now();
  let timer;
  const paint = job => {
    const events = job.events || [];
    const reached = new Set(events.map(e => e.stage));
    const lastStage = events.length ? events[events.length - 1].stage : 'queued';
    const idx = STAGES.findIndex(s => s[0] === lastStage);
    const secs = Math.round((Date.now() - (job.created_at || started)) / 1000);
    box.innerHTML = `
      <div class="progress" aria-live="polite">
        <h2>Researching “${esc(job.app || '')}”</h2>
        <span class="hint">${secs}s elapsed · you can leave this page and come back</span>
        <ol class="stages">
          ${STAGES.map(([key, label], i) => {
            const ev = [...events].reverse().find(e => e.stage === key);
            const cls = job.status === 'failed' ? (reached.has(key) ? 'done' : '') : (i < idx || key === 'done' && reached.has('done') ? 'done' : i === idx ? 'now' : '');
            return `<li class="${cls}"><span class="dot"></span><span>${esc(label)}${ev && ev.message && key !== 'done' ? `<small>${esc(ev.message)}</small>` : ''}</span></li>`;
          }).join('')}
        </ol>
        ${job.status === 'failed' ? `<p class="err">${esc(job.error || 'The agent failed.')}</p>` : ''}
      </div>`;
  };
  const tick = async () => {
    try {
      const res = await fetch(`/api/job/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!res.ok) { sessionStorage.removeItem('pendingJob'); box.innerHTML = ''; return; }
      const job = await res.json();
      paint(job);
      if (job.status === 'done' && job.slug) {
        sessionStorage.removeItem('pendingJob');
        history.pushState({}, '', `/guide/${job.slug}`);
        return route();
      }
      if (job.status === 'failed') { sessionStorage.removeItem('pendingJob'); return; }
    } catch { /* keep polling through blips */ }
    if (document.body.contains(box)) timer = setTimeout(tick, 2500);
  };
  clearTimeout(timer);
  tick();
}

// ---------- guide ----------
async function renderGuide(slug) {
  app.innerHTML = `<a class="back" href="/" data-link>← All guides</a><p class="empty">Loading guide…</p>`;
  let g;
  try {
    const res = await fetch(`/api/guide/${encodeURIComponent(slug)}`);
    if (!res.ok) throw new Error();
    g = await res.json();
  } catch {
    app.innerHTML = `<a class="back" href="/" data-link>← All guides</a><h1>Guide not found</h1><p>There's no guide called “${esc(slug)}”. Go back and search for the app. The agent can research it.</p>`;
    return;
  }
  document.title = `${g.app_name} OAuth setup guide — OAuth Field Guide`;
  const sources = Object.fromEntries(list(g.sources).map(s => [s.id, s]));
  const done = JSON.parse(localStorage.getItem(`steps:${slug}`) || '[]');
  const counts = { tested: 0, sourced: 0, inferred: 0, unknown: 0 };
  (function count(n) {
    if (Array.isArray(n)) return n.forEach(count);
    if (!n || typeof n !== 'object') return;
    if (n.evidence && counts[n.evidence.status] !== undefined) counts[n.evidence.status]++;
    Object.values(n).forEach(count);
  })(g);
  const v = g.generated?.verification;
  const gen = g.generated || {};

  const steps = list(g.steps);
  const phases = ['create', 'configure', 'approve', 'connect'].filter(p => steps.some(s => s.phase === p));
  const other = steps.filter(s => !PHASES[s.phase]);
  let stepIndex = 0;
  const stepHtml = s => {
    const i = stepIndex++;
    return `<div class="step ${done.includes(i) ? 'checked' : ''}">
      <input type="checkbox" data-step="${i}" ${done.includes(i) ? 'checked' : ''} aria-label="Mark step done: ${esc(s.title)}">
      <div>
        <h3>${esc(s.title)} <span class="owner ${s.owner === 'agent' ? 'agent' : ''}">${s.owner === 'agent' ? 'agent can do' : s.owner === 'either' ? 'you or agent' : 'you'}</span> ${/\d/.test(String(s.minutes || '')) ? `<span class="tag">~${esc(s.minutes)} min</span>` : ''} ${evBadge(s.evidence, sources)}</h3>
        <p>${esc(s.detail)}</p>
        ${list(s.fields).length ? `<table class="fields">${list(s.fields).map(f => `<tr><td>${esc(f.name)}</td><td>${esc(f.value)}</td></tr>`).join('')}</table>` : ''}
        ${evNote(s.evidence)}
      </div></div>`;
  };

  const probes = list(g.endpoints?.probes);
  app.innerHTML = `
    <a class="back" href="/" data-link>← All guides</a>
    <div class="g-head">
      <div>
        <h1>${esc(g.app_name)} OAuth app setup</h1>
        <div class="g-meta">${esc(g.category || '')}${g.website && safeUrl(g.website) ? ` · <a href="${esc(g.website)}" target="_blank" rel="noopener noreferrer">${esc(g.website.replace(/^https?:\/\//, ''))}</a>` : ''} · ${gen.by === 'agent' ? `Researched by agent ${esc(new Date(gen.at).toLocaleString())}` : `Hand-checked ${esc(gen.at || '')}`}</div>
      </div>
      <div class="g-actions">
        <button class="btn ghost" id="share">Copy link</button>
        <button class="btn ghost" id="md">Copy as Markdown</button>
      </div>
    </div>

    <div class="verdict">
      <p>${esc(g.verdict?.headline)}</p>
      ${meter(g.verdict?.difficulty, g.verdict?.difficulty_label)}
    </div>

    <div class="stats">
      <div class="stat"><b>Hands-on work</b><span class="${disputed(g.effort?.evidence) ? 'disputed' : ''}">${esc(g.effort?.hands_on || 'Unknown')}</span>${disputedNote(g.effort?.evidence)}</div>
      <div class="stat"><b>Waiting</b><span class="${disputed(g.effort?.evidence) ? 'disputed' : ''}">${esc(g.effort?.waiting || 'Unknown')}</span>${disputedNote(g.effort?.evidence)}</div>
      <div class="stat"><b>Evidence</b><span><span class="ev tested">${counts.tested} tested</span> <span class="ev sourced">${counts.sourced} sourced</span> <span class="ev inferred">${counts.inferred} inferred</span> <span class="ev unknown">${counts.unknown} unknown</span></span></div>
    </div>
    ${g.effort?.evidence ? `<p class="hint">Effort estimate ${evBadge(g.effort.evidence, sources)} ${evNote(g.effort.evidence)}</p>` : ''}

    <section class="g-section">
      <h2>How hard it is depends on what you ask for</h2>
      <p class="sub">The same provider can be a 15-minute setup or a multi-week review, depending on the scopes you request.</p>
      <div class="box table-wrap"><table>
        <thead><tr><th>You want to</th><th>Scopes</th><th>Difficulty</th><th>First token</th><th>Production</th><th>Review</th></tr></thead>
        <tbody>${list(g.tiers).map(t => `<tr>
          <td><b>${esc(t.name)}</b><span class="ev-note">${esc(t.why)}</span> ${evBadge(t.evidence, sources)}${evNote(t.evidence)}</td>
          <td>${list(t.scopes).map(s => `<code>${esc(s)}</code>`).join('<br>')}</td>
          <td>${meter(t.difficulty, '')}</td>
          <td>${esc(t.time_to_first_token)}</td>
          <td>${esc(t.time_to_production)}</td>
          <td>${esc(t.review)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No tiers identified.</td></tr>'}</tbody>
      </table></div>
    </section>

    <section class="g-section">
      <h2>What the agent can do, and where you take over</h2>
      <div class="split">
        <div class="box"><h3>Agent can do</h3><ul>${list(g.handoff?.agent_can).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Nothing identified</li>'}</ul></div>
        <div class="box"><h3>You must do</h3><ul>${list(g.handoff?.you_must).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Nothing identified</li>'}</ul></div>
      </div>
    </section>

    ${list(g.prerequisites).length ? `<section class="g-section"><h2>Before you start</h2><ul class="list box">${list(g.prerequisites).map(p => `<li>${esc(p.text)} ${evBadge(p.evidence, sources)}${evNote(p.evidence)}</li>`).join('')}</ul></section>` : ''}

    <section class="g-section">
      <h2>Steps</h2>
      <p class="sub">Tick steps off as you go. Your progress is saved in this browser.</p>
      ${phases.map(p => `<div class="phase">${esc(PHASES[p])}</div><div class="box">${steps.filter(s => s.phase === p).map(stepHtml).join('')}</div>`).join('')}
      ${other.length ? `<div class="phase">Other</div><div class="box">${other.map(stepHtml).join('')}</div>` : ''}
    </section>

    ${g.approval ? `<section class="g-section"><h2>Approval</h2><div class="box" style="padding:16px 18px">
      <p style="margin:0 0 8px">${esc(g.approval.summary)} ${evBadge(g.approval.evidence, sources)}</p>
      ${g.approval.when_required ? `<p style="margin:0 0 8px;color:var(--ink-2)"><b>When it applies:</b> ${esc(g.approval.when_required)}</p>` : ''}
      ${list(g.approval.asks_for).length ? `<p style="margin:0 0 8px;color:var(--ink-2)"><b>They will ask for:</b> ${list(g.approval.asks_for).map(esc).join(' · ')}</p>` : ''}
      <p style="margin:0;color:var(--ink-2)"><b>Typical wait:</b> <span class="${disputed(g.approval.evidence) ? 'disputed' : ''}">${esc(g.approval.typical_wait || 'Not published')}</span>${disputedNote(g.approval.evidence)}</p>
      ${evNote(g.approval.evidence)}</div></section>` : ''}

    <section class="g-section">
      <h2>Where you'll get stuck</h2>
      <p class="sub">The errors you or your users will see, and how to fix them.</p>
      <div class="box">${list(g.blockers).map(b => `<div class="blocker">
        <span class="sym">${esc(b.symptom)}</span> ${evBadge(b.evidence, sources)}
        <dl><dt>Seen by</dt><dd>${esc(b.who_sees || '—')}</dd><dt>Cause</dt><dd>${esc(b.cause)}</dd><dt>Fix</dt><dd>${esc(b.fix)}</dd></dl>
        ${evNote(b.evidence)}</div>`).join('') || '<p class="empty">No known blockers recorded.</p>'}</div>
    </section>

    ${list(g.scopes).length ? `<section class="g-section"><h2>Scopes</h2><div class="box table-wrap"><table>
      <thead><tr><th>Scope</th><th>Grants</th><th>Review</th><th>Evidence</th></tr></thead>
      <tbody>${list(g.scopes).map(s => `<tr><td><code>${esc(s.scope)}</code></td><td>${esc(s.grants)}</td><td>${esc(s.review)}</td><td>${evBadge(s.evidence, sources)}${evNote(s.evidence)}</td></tr>`).join('')}</tbody>
    </table></div></section>` : ''}

    ${list(g.nuances).length ? `<section class="g-section"><h2>Things that catch people out</h2><ul class="list box">${list(g.nuances).map(n => `<li>${esc(n.text)} ${evBadge(n.evidence, sources)}${evNote(n.evidence)}</li>`).join('')}</ul></section>` : ''}

    <section class="g-section">
      <h2>What the agent tested</h2>
      <p class="sub">Real requests sent to ${esc(g.app_name)} with a fake client ID. Nothing gets registered, but the responses show whether the endpoints are live and how they reject bad input.</p>
      <div class="box table-wrap"><table>
        <thead><tr><th>Endpoint</th><th>Value</th></tr></thead>
        <tbody>
          <tr><td>Authorize</td><td><code>${esc(g.endpoints?.authorize || 'Unknown')}</code></td></tr>
          <tr><td>Token</td><td><code>${esc(g.endpoints?.token || 'Unknown')}</code></td></tr>
          <tr><td>Discovery</td><td><code>${esc(g.endpoints?.discovery || 'None found')}</code></td></tr>
          <tr><td>PKCE</td><td>${esc(g.endpoints?.pkce || 'Unknown')}</td></tr>
        </tbody></table></div>
      ${probes.length ? `<div class="box table-wrap" style="margin-top:12px"><table style="table-layout:fixed">
        <colgroup><col style="width:38%"><col style="width:72px"><col></colgroup>
        <thead><tr><th>Probe</th><th>Status</th><th>What we saw</th></tr></thead>
        <tbody>${probes.map(p => `<tr><td><b>${esc(p.name)}</b><span class="ev-note mono">${esc(p.request)}</span></td><td class="status-code">${esc(p.status ?? '—')}</td><td><ul class="probe-obs">${list(p.observations).map(o => `<li>${esc(o)}</li>`).join('')}</ul></td></tr>`).join('')}</tbody>
      </table></div>` : `<p class="hint" style="margin-top:10px">No probe results for this guide yet.</p>`}
    </section>

    <section class="g-section">
      <h2>How much to trust this guide</h2>
      <div class="box" style="padding:16px 18px;font-size:15px;color:var(--ink-2)">
        ${gen.by === 'agent'
          ? `<p style="margin:0 0 6px">The agent read ${esc(gen.pages_read ?? '?')} pages and ran ${probes.length} probes. ${v ? (v.fact_check_ran ? `A separate fact-check compared ${esc(v.claims_checked)} sourced claims with their sources: ${esc(v.supported || 0)} supported, ${esc(v.partial || 0)} partly supported, ${esc(v.unsupported || 0)} unsupported (downgraded to inferred), ${esc(v.contradicted || 0)} contradicted (marked unknown).` : 'The fact-check step did not run, so treat sourced claims with extra care.') : ''} ${v && v.guardrail_downgrades ? `${esc(v.guardrail_downgrades)} claims were downgraded automatically because they cited a source or probe that doesn't exist.` : ''}</p>`
          : `<p style="margin:0 0 6px">${esc(gen.notes || 'Hand-checked against the sources below.')}</p>`}
        <p style="margin:0">Generated ${esc(gen.at || '')}. Provider rules change, so check anything marked inferred or unknown before you rely on it.</p>
      </div>
      ${list(g.open_questions).length ? `<h3 style="font-size:16px;margin:18px 0 8px">Still unverified</h3><ul class="list box">${list(g.open_questions).map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}
      <h3 style="font-size:16px;margin:18px 0 8px">Sources</h3>
      <ol class="list box sources">${list(g.sources).map(s => `<li><span class="tag">${esc(s.id)}</span> ${safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : esc(s.title)} <span class="tag">accessed ${esc(s.accessed || '')}</span></li>`).join('') || '<li>No sources cited.</li>'}</ol>
    </section>`;

  app.querySelectorAll('input[data-step]').forEach(cb => cb.addEventListener('change', () => {
    const i = Number(cb.dataset.step);
    const set = new Set(JSON.parse(localStorage.getItem(`steps:${slug}`) || '[]'));
    cb.checked ? set.add(i) : set.delete(i);
    localStorage.setItem(`steps:${slug}`, JSON.stringify([...set]));
    cb.closest('.step').classList.toggle('checked', cb.checked);
  }));
  document.getElementById('share').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast(location.href); }
  });
  document.getElementById('md').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(toMarkdown(g)); toast('Markdown copied. Paste it into Notion, GitHub or Slack.'); } catch { toast('Copy failed'); }
  });
  app.focus();
}

function toMarkdown(g) {
  const src = Object.fromEntries(list(g.sources).map(s => [s.id, s]));
  const ev = e => (!e ? '' : e.status === 'sourced' && src[e.source] ? ` _[sourced: ${src[e.source].url}]_` : ` _[${e.status}${e.note ? ': ' + e.note : ''}]_`);
  const L = [];
  L.push(`# ${g.app_name} OAuth app setup`, '', `**Difficulty:** ${g.verdict?.difficulty_label || ''} (${g.verdict?.difficulty || '?'}/5)`, '', g.verdict?.headline || '', '');
  L.push(`- **Hands-on work:** ${g.effort?.hands_on || 'Unknown'}`, `- **Waiting:** ${g.effort?.waiting || 'Unknown'}`, '');
  L.push('## By scope tier', '', '| You want to | Scopes | Difficulty | First token | Production | Review |', '|---|---|---|---|---|---|');
  list(g.tiers).forEach(t => L.push(`| ${t.name} | ${list(t.scopes).join(', ')} | ${t.difficulty}/5 | ${t.time_to_first_token} | ${t.time_to_production} | ${t.review} |`));
  L.push('', '## Steps', '');
  list(g.steps).forEach((s, i) => {
    L.push(`${i + 1}. **${s.title}** (${s.owner === 'agent' ? 'agent can do' : 'you'}): ${s.detail}${ev(s.evidence)}`);
    list(s.fields).forEach(f => L.push(`   - ${f.name}: ${f.value}`));
  });
  if (g.approval) L.push('', '## Approval', '', `${g.approval.summary}${ev(g.approval.evidence)}`, '', `Typical wait: ${g.approval.typical_wait || 'Not published'}`);
  L.push('', '## Blockers', '');
  list(g.blockers).forEach(b => L.push(`- \`${b.symptom}\`: ${b.cause} **Fix:** ${b.fix}${ev(b.evidence)}`));
  L.push('', '## Agent vs you', '', '**Agent can:** ' + list(g.handoff?.agent_can).join('; '), '', '**You must:** ' + list(g.handoff?.you_must).join('; '));
  if (list(g.open_questions).length) L.push('', '## Unverified', '', ...list(g.open_questions).map(q => `- ${q}`));
  L.push('', '## Sources', '', ...list(g.sources).map(s => `- [${s.title}](${s.url})`), '', `_Guide: ${location.href}_`);
  return L.join('\n');
}

route();
