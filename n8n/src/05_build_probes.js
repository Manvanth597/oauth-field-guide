// Turn the plan into harmless, real requests against the provider.
// These are the agent's "setup attempts": a fake client_id never creates anything,
// but the provider's response proves the endpoint is live and shows how it rejects bad input.
// n8n's Code sandbox doesn't always expose URL(), so everything here is plain string work.
const { plan } = $('Parse plan').first().json;
const isUrl = u => /^https?:\/\/[^\s\/?#]+/i.test(String(u || ''));
const hostOf = u => ((String(u || '').match(/^https?:\/\/([^\/?#:\s]+)/i) || [])[1] || '').toLowerCase();
const probes = [];
const add = (name, kind, url) => {
  if (!isUrl(url) || probes.some(p => p.url === url)) return;
  probes.push({ name, kind, url });
};

const host = hostOf(plan.website);
for (const u of (plan.discovery_url_guesses || []).slice(0, 2)) add('OpenID discovery (planner guess)', 'discovery', u);
if (host) {
  add('OpenID discovery (standard path)', 'discovery', `https://${host}/.well-known/openid-configuration`);
  add('OAuth server metadata (RFC 8414 path)', 'discovery', `https://${host}/.well-known/oauth-authorization-server`);
}
if (isUrl(plan.authorize_url_guess)) {
  const base = String(plan.authorize_url_guess).split('#')[0];
  const params = {
    client_id: 'oauth-guide-probe-invalid',
    response_type: 'code',
    redirect_uri: 'https://example.com/callback',
    state: 'probe',
  };
  const qs = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  add('Authorize endpoint with a fake client_id', 'authorize', base + (base.includes('?') ? '&' : '?') + qs);
}

const list = probes.slice(0, 5);
// Always emit at least one item so the workflow keeps going.
return list.length ? list.map(p => ({ json: p })) : [{ json: { name: 'No probe target found', kind: 'none', url: 'https://example.com' } }];
