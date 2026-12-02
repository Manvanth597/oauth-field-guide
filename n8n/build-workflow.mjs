// Assembles n8n/oauth-guide-agent.json from the node code in n8n/src.
// Run: node n8n/build-workflow.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const code = f => readFileSync(join(here, 'src', f), 'utf8');

const cred = name => ({ httpHeaderAuth: { id: name.toLowerCase().replace(/[^a-z]+/g, '-'), name } });
const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };
const soft = { onError: 'continueRegularOutput' };

let x = 0;
const nodes = [];
const node = (name, type, typeVersion, parameters, extra = {}) => {
  nodes.push({ id: randomUUID(), name, type, typeVersion, position: [x, extra.row ?? 0], parameters, ...extra, row: undefined });
  x += 240;
  return name;
};
const codeNode = (name, file, extra = {}) =>
  node(name, 'n8n-nodes-base.code', 2, { mode: 'runOnceForAllItems', jsCode: code(file) }, extra);

const jsonPost = (url, bodyExpr, credName, extra = {}, headers = []) =>
  ({
    method: 'POST',
    url,
    authentication: 'genericCredentialType',
    genericAuthType: 'httpHeaderAuth',
    ...(headers.length ? { sendHeaders: true, headerParameters: { parameters: headers } } : {}),
    sendBody: true,
    specifyBody: 'json',
    jsonBody: bodyExpr,
    options: { timeout: 120000, ...extra },
  });

const httpNode = (name, params, credName, extra = {}) =>
  node(name, 'n8n-nodes-base.httpRequest', 4.2, params, { credentials: cred(credName), ...extra });

const CALLBACK = "={{ $('Normalize request').first().json.callback_url }}";
const progress = (name, stage, messageExpr) =>
  httpNode(name, jsonPost(CALLBACK,
    `={{ JSON.stringify({ job_id: $('Normalize request').first().json.job_id, stage: '${stage}', message: ${messageExpr} }) }}`,
    'Worker callback secret', { timeout: 10000 }), 'Worker callback secret', { executeOnce: true, ...soft });

const claude = name => httpNode(name,
  jsonPost('https://api.anthropic.com/v1/messages', '={{ JSON.stringify($json.anthropic_body) }}', 'Anthropic API', { timeout: 180000 },
    [{ name: 'anthropic-version', value: '2023-06-01' }]),
  'Anthropic API', retry);

const order = [];
const push = n => order.push(n);

push(node('Webhook: start job', 'n8n-nodes-base.webhook', 2, {
  httpMethod: 'POST', path: 'oauth-guide', authentication: 'headerAuth', responseMode: 'onReceived', options: { responseCode: 202 },
}, { webhookId: randomUUID(), credentials: cred('Agent webhook secret') }));
push(codeNode('Normalize request', '01_normalize.js'));
push(progress('Report: researching', 'researching', "'Searching for ' + $('Normalize request').first().json.app + ' developer docs'"));
push(codeNode('Build search queries', '02_build_queries.js'));
push(httpNode('Tavily search', jsonPost('https://api.tavily.com/search',
  "={{ JSON.stringify({ query: $json.query, max_results: 6, search_depth: 'basic' }) }}", 'Tavily API'), 'Tavily API', retry));
push(codeNode('Collect search results', '03_collect_search.js'));
push(claude('Claude: plan research'));
push(codeNode('Parse plan', '04_parse_plan.js'));
push(progress('Report: reading docs', 'reading_docs', "'Reading ' + $('Parse plan').first().json.plan.read_urls.length + ' pages from ' + ($('Parse plan').first().json.plan.website || 'the web')"));
push(httpNode('Tavily extract', jsonPost('https://api.tavily.com/extract',
  "={{ JSON.stringify({ urls: $('Parse plan').first().json.plan.read_urls, extract_depth: 'basic' }) }}", 'Tavily API'), 'Tavily API', { ...retry, executeOnce: true }));
push(httpNode('Tavily follow-up search', jsonPost('https://api.tavily.com/search',
  "={{ JSON.stringify({ query: $('Parse plan').first().json.gap_query, max_results: 4, search_depth: 'basic', include_raw_content: true, include_domains: ($('Parse plan').first().json.plan.official_doc_domains || []).slice(0, 3) }) }}", 'Tavily API'), 'Tavily API', { ...retry, executeOnce: true, ...soft }));
push(progress('Report: probing', 'probing', "'Testing the live OAuth endpoints'"));
push(codeNode('Build probes', '05_build_probes.js'));
push(node('Probe endpoint', 'n8n-nodes-base.httpRequest', 4.2, {
  method: 'GET', url: '={{ $json.url }}',
  options: { timeout: 10000, redirect: { redirect: { followRedirects: false } }, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } },
}, soft));
push(node('Probe token endpoint', 'n8n-nodes-base.httpRequest', 4.2, {
  method: 'POST', url: "={{ $('Parse plan').first().json.plan.token_url_guess || 'https://example.com/no-token-url' }}",
  sendBody: true, contentType: 'form-urlencoded',
  bodyParameters: { parameters: [
    { name: 'grant_type', value: 'authorization_code' },
    { name: 'code', value: 'oauth-guide-probe-invalid-code' },
    { name: 'client_id', value: 'oauth-guide-probe-invalid' },
    { name: 'redirect_uri', value: 'https://example.com/callback' },
  ] },
  options: { timeout: 10000, redirect: { redirect: { followRedirects: false } }, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } },
}, { executeOnce: true, ...soft }));
push(codeNode('Interpret probes', '06_interpret_probes.js'));
push(progress('Report: writing', 'writing', "'Writing the guide from ' + $('Interpret probes').first().json.probes.length + ' probe results and the docs'"));
push(codeNode('Build writer prompt', '07_build_writer_prompt.js'));
push(claude('Claude: write guide'));
push(codeNode('Parse guide', '08_parse_guide.js'));
push(progress('Report: verifying', 'verifying', "'Fact-checking ' + $('Parse guide').first().json.claims_checked + ' claims against their sources'"));
push(httpNode('Claude: fact-check', jsonPost('https://api.anthropic.com/v1/messages',
  "={{ JSON.stringify($('Parse guide').first().json.anthropic_body) }}", 'Anthropic API', { timeout: 180000 },
  [{ name: 'anthropic-version', value: '2023-06-01' }]), 'Anthropic API', { ...retry, ...soft }));
push(codeNode('Apply fact-check', '09_apply_verification.js'));
push(httpNode('Callback: guide ready', jsonPost('={{ $json.callback_url }}', '={{ JSON.stringify($json.payload) }}', 'Worker callback secret', { timeout: 30000 }),
  'Worker callback secret', retry));

// Lay nodes out in two rows so the canvas stays readable.
nodes.forEach((n, i) => { delete n.row; n.position = [(i % 12) * 240, Math.floor(i / 12) * 260]; });

const connections = {};
for (let i = 0; i < order.length - 1; i++) {
  connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] };
}

const workflow = {
  id: 'oauthGuideAgent01',
  name: 'OAuth Guide Agent',
  nodes,
  connections,
  settings: { executionOrder: 'v1' },
  pinData: {},
  active: false,
};
writeFileSync(join(here, 'oauth-guide-agent.json'), JSON.stringify(workflow, null, 2));
console.log(`Wrote ${nodes.length} nodes`);
