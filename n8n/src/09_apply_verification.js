// Apply the fact-check, attach sources and probes, and produce the final guide.
const req = $('Normalize request').first().json;
const { plan } = $('Parse plan').first().json;
const { probes } = $('Interpret probes').first().json;
const pack = $('Build writer prompt').first().json;
const parsed = $('Parse guide').first().json;
const guide = parsed.guide;

let checks = [];
try {
  const text = ($input.first().json.content || []).map(c => c.text || '').join('');
  const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  checks = Array.isArray(j.checks) ? j.checks : [];
} catch (e) {
  // If the fact-check fails, ship the guide but say so; never pretend it was verified.
}
const byId = Object.fromEntries(checks.map(c => [c.id, c]));
const tally = { supported: 0, partial: 0, unsupported: 0, contradicted: 0 };
guide.open_questions = Array.isArray(guide.open_questions) ? guide.open_questions.filter(Boolean) : [];

function walk(node) {
  if (Array.isArray(node)) return node.forEach(walk);
  if (!node || typeof node !== 'object') return;
  const c = node.id && byId[node.id];
  if (c && node.evidence) {
    const ev = node.evidence;
    tally[c.verdict] = (tally[c.verdict] || 0) + 1;
    ev.check = c.verdict;
    if (c.verdict === 'partial') ev.note = [ev.note, `Fact-check: ${c.note}`].filter(Boolean).join(' ');
    if (c.verdict === 'unsupported') {
      ev.status = 'inferred';
      ev.note = [ev.note, `Fact-check: the cited source doesn't say this. ${c.note}`].filter(Boolean).join(' ');
    }
    if (c.verdict === 'contradicted') {
      ev.status = 'unknown';
      ev.note = [ev.note, `Fact-check: the source says otherwise. ${c.note}`].filter(Boolean).join(' ');
      guide.open_questions.push(`Conflicting information: ${c.note}`);
    }
  }
  Object.values(node).forEach(walk);
}
walk(guide);

// Keep only sources the guide actually cites, plus a list of everything the agent read.
const cited = new Set();
(function find(n) {
  if (Array.isArray(n)) return n.forEach(find);
  if (!n || typeof n !== 'object') return;
  if (n.evidence && n.evidence.source) cited.add(n.evidence.source);
  Object.values(n).forEach(find);
})(guide);

const accessed = new Date().toISOString().slice(0, 10);
const final = {
  schema_version: 1,
  ...guide,
  slug: plan.slug,
  app_name: guide.app_name || plan.canonical_name || req.app,
  website: guide.website || plan.website || '',
  generated: {
    by: 'agent',
    at: new Date().toISOString(),
    requested_as: req.app,
    models: { plan: req.config.plan_model, writer: req.config.writer_model, verifier: req.config.verifier_model },
    pages_read: pack.sources.filter(s => s.kind === 'page' || s.kind === 'official').length,
    official_sources: pack.sources.filter(s => s.kind === 'official').length,
    verification: {
      claims_checked: parsed.claims_checked,
      fact_check_ran: checks.length > 0,
      ...tally,
      guardrail_downgrades: parsed.downgrades.length,
    },
  },
  endpoints: { ...(guide.endpoints || {}), probes },
  sources: pack.sources.filter(s => cited.has(s.id)).map(s => ({ ...s, accessed })),
  sources_read: pack.sources.map(s => ({ title: s.title, url: s.url, kind: s.kind })),
};

return [{ json: { job_id: req.job_id, callback_url: req.callback_url, payload: { job_id: req.job_id, status: 'done', guide: final } } }];
