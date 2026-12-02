// Record what each probe actually observed. Facts only; the writer decides what they mean.
const targets = $('Build probes').all().map(i => i.json);
const responses = $('Probe endpoint').all().map(i => i.json);
const tokenRes = $('Probe token endpoint').first().json;
const { plan } = $('Parse plan').first().json;
const at = new Date().toISOString();

function summarize(target, r) {
  const status = r.statusCode ?? r.status ?? null;
  const headers = r.headers || {};
  const raw = r.body ?? r.data ?? '';
  const body = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const out = {
    name: target.name,
    kind: target.kind,
    request: `${target.method || 'GET'} ${target.url}`,
    status,
    at,
    observations: [],
  };
  if (r.error) {
    out.observations.push(`Request failed: ${String(r.error.message || r.error).slice(0, 200)}`);
    return out;
  }
  if (headers.location) out.observations.push(`Redirects to ${String(headers.location).slice(0, 200)}`);
  if (headers['content-type']) out.observations.push(`Content-Type: ${headers['content-type']}`);

  if (target.kind === 'discovery') {
    try {
      const j = JSON.parse(body);
      if (j.authorization_endpoint) {
        out.observations.push(`Discovery document found. authorization_endpoint=${j.authorization_endpoint}`);
        if (j.token_endpoint) out.observations.push(`token_endpoint=${j.token_endpoint}`);
        if (j.code_challenge_methods_supported) out.observations.push(`code_challenge_methods_supported=${JSON.stringify(j.code_challenge_methods_supported)}`);
        if (j.grant_types_supported) out.observations.push(`grant_types_supported=${JSON.stringify(j.grant_types_supported)}`);
        if (j.scopes_supported) out.observations.push(`scopes_supported (first 25)=${JSON.stringify(j.scopes_supported.slice(0, 25))}`);
        if (j.registration_endpoint) out.observations.push(`registration_endpoint=${j.registration_endpoint} (dynamic client registration advertised)`);
        return out;
      }
    } catch (e) {}
    out.observations.push('No OAuth/OIDC discovery document at this path.');
    return out;
  }

  const text = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const hits = (text.match(/(invalid[_ ]client[^.]{0,80}|client[_ ]id[^.]{0,80}|error[^.]{0,80}|redirect[_ ]uri[^.]{0,80})/gi) || []).slice(0, 3);
  if (hits.length) out.observations.push(`Response mentions: ${hits.map(h => `"${h.trim()}"`).join(' | ')}`);
  out.observations.push(`Body excerpt: ${text.slice(0, 300)}`);
  return out;
}

// Pair by index first (n8n keeps item order), then drop the placeholder.
const results = targets
  .map((t, i) => [t, responses[i] || {}])
  .filter(([t]) => t.kind !== 'none')
  .map(([t, r]) => summarize(t, r));

if (plan.token_url_guess) {
  results.push(summarize(
    { name: 'Token endpoint with a fake code and client', kind: 'token', url: plan.token_url_guess, method: 'POST' },
    tokenRes || {},
  ));
}

return [{ json: { probes: results } }];
