// Parse the planner's JSON and sanity-check it in code (no blind trust).
const req = $('Normalize request').first().json;
const text = ($input.first().json.content || []).map(c => c.text || '').join('');

function parseJson(t) {
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Planner returned no JSON');
  return JSON.parse(t.slice(start, end + 1));
}
const plan = parseJson(text);

const isHttp = u => typeof u === 'string' && /^https?:\/\//i.test(u);
const searchUrls = $('Collect search results').first().json.search_results.map(r => r.url);

// n8n's Code sandbox doesn't always expose URL(), so parse hosts with a regex.
const hostOf = u => ((String(u || '').match(/^https?:\/\/([^\/?#:\s]+)/i) || [])[1] || '').toLowerCase();

// Only read URLs that were real search results or are on the app's own site.
const siteHost = hostOf(plan.website).replace(/^www\./, '');
const readUrls = (plan.read_urls || [])
  .filter(isHttp)
  .filter(u => searchUrls.includes(u) || (siteHost && hostOf(u).endsWith(siteHost)))
  .slice(0, req.config.max_read_urls);
// Fall back to the top search results if the planner gave nothing usable.
const finalUrls = readUrls.length ? readUrls : searchUrls.slice(0, 4);

const slug = String(plan.slug || plan.canonical_name || req.app)
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'app';

return [{
  json: {
    plan: { ...plan, slug, read_urls: finalUrls },
    gap_query: plan.gap_query || `${plan.canonical_name || req.app} OAuth app review how long approval`,
  },
}];
