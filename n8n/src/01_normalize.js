// Normalize the request coming from the Cloudflare Worker.
// Expected body: { job_id, app, callback_url }
const body = $input.first().json.body || {};
const app = String(body.app || '').trim().slice(0, 120);
if (!app) throw new Error('Missing "app" in request body');
if (!body.job_id || !body.callback_url) throw new Error('Missing job_id or callback_url');

// Change models here, in one place.
const config = {
  plan_model: 'claude-haiku-5-5',
  // Haiku for all three: Sonnet's default thinking used up the whole token budget before writing (found on the first real run).
  writer_model: 'claude-haiku-5-5',
  verifier_model: 'claude-haiku-5-5',
  max_read_urls: 6,
  max_chars_per_page: 12000, // was 7000: Notion's review timeline sat past the cut-off
};

return [{
  json: {
    job_id: String(body.job_id),
    app,
    callback_url: String(body.callback_url),
    started_at: new Date().toISOString(),
    config,
  },
}];
