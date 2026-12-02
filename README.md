# OAuth Field Guide
 
**How long until your agent can connect to an app?**
Type an app name. You get a shareable guide covering how to create the provider's OAuth app, how hard approval is, how long it takes, where you'll get stuck, and which parts an agent can do for you. Every claim is labelled with how we know it.
 
- **Live:** https://oauth-field-guide.vmmanvanth.workers.dev (the library works any time; live research runs only while the n8n agent on my laptop is online)
- **Built for:** Agentic AI Buildathon (C33), AI Integrations assignment
---
 
## The problem, as I understand it
 
Two OAuth relationships get confused all the time:
 
1. **Once per integration:** the developer registers an *OAuth app* with the provider and gets a client ID and secret. Some providers then review the app before it can go live.
2. **Once per end user:** each user sees a consent screen, clicks Allow, and the developer's agent gets a token.
(2) is well documented. (1) is where developers lose days, so this product covers (1).
 
**Key insight: difficulty depends on the scopes you ask for, not on the provider.** "Sign in with Google" takes minutes, and reading Gmail can take weeks of verification. So every guide rates difficulty per scope tier, not once per app. Developers can often get around a review by asking for less.
 
## How it works
 
```
Browser ──► Cloudflare Worker (+ D1) ──► n8n agent workflow ──► Tavily (search/read) + Claude (plan/write/fact-check)
   ▲              │      ▲                      │
   └── polls ─────┘      └──── progress + finished guide (callback, shared secret)
```
 
**The agent pipeline (n8n, 24 nodes):**
1. **Search:** three targeted searches (registration docs, review requirements, common errors).
2. **Plan** (Claude Haiku; every Claude step runs on Haiku): pick the official domain, choose up to 6 pages to read, guess the endpoints, find the biggest gap.
3. **Read:** extract those pages, plus one follow-up search for the gap.
4. **Probe:** real requests to the provider: OIDC discovery, plus the authorize and token endpoints with a **fake client_id**. Nothing gets registered, but the responses prove the endpoints are live and show the actual error behaviour. This is the agent *attempting* setup, not just reading about it.
5. **Write** (Claude Haiku): a structured guide in which every claim has an evidence label.
6. **Guardrails in code:** a claim citing a source the agent never fetched, or a probe that never ran, gets downgraded automatically.
7. **Fact-check** (a separate Claude call): each sourced claim is compared with its source excerpt. Unsupported claims become *inferred*. Contradicted claims become *unknown*, get added to "Still unverified", and are struck through in the UI.
## Key decisions
 
| Decision | Why |
|---|---|
| Evidence labels on every claim: **tested / sourced / inferred / unknown** | Developers act on this guidance. A confident wrong wait time is worse than "not published". |
| Source IDs are assigned in code, not by the LLM | The model can't cite a URL that the agent didn't fetch. |
| Fact-check is a separate model call that sees only the source excerpt | The writer doesn't get to grade its own work. |
| Difficulty rated **per scope tier** | It's what actually decides how long the setup takes. |
| A bounded pipeline instead of an open-ended agent loop | Predictable cost (~6–8 Tavily credits, 3 Claude calls per guide) and latency (1–3 min), and every step can be inspected in n8n. |
| Async jobs: start → poll → callback | Research takes minutes, and a synchronous webhook would time out mid-demo. The progress UI also shows what the agent is doing. |
| Seed guides bundled as static files | The library still works when the n8n machine is off. Only live generation needs it. |
| Hand-checked seeds can't be overwritten by agent output | Curated content wins. |
| Least privilege | Webhook and callback each have their own shared secret. API keys live only in n8n credentials. Scraped text is treated as data, and prompts tell the model to ignore instructions inside it. All guide text is escaped in the UI. |
 
## What was tested
 
- **End to end, with mocked Tavily/Anthropic/provider:** Worker → n8n → probes → write → fact-check → callback → D1 → UI. This run caught a real bug: `URL()` isn't available in n8n's Code sandbox, so the agent was silently building zero probes. Fixed by using string parsing.
- **Guardrails:** a fake source ID and a made-up probe name were both downgraded. A contradicted wait time was struck through and added to open questions.
- **Security:** a `<script>` planted in guide text rendered as text and didn't execute. Webhook without the secret → 403. Callback without the secret → 401.
- **Manual OAuth flow on GitHub:** registered an app, consented, exchanged the code with curl, called the API, broke it on purpose. 7 tested claims, and three findings that aren't on the docs pages read (form label, 404 on a bad client_id, the `iss` parameter).
- **First real runs** (Slack, Notion): caught a second real bug. The newer Sonnet model thinks by default and used its whole token budget before writing, so the parser refused the empty answer. Fixed by moving every step to Haiku.
- **Agent guides checked by hand against official docs** (Notion, Gmail, Instagram, Shopify): about 17 of 28 claims fully right. The misses are mostly **omissions** (Notion's required `owner=user`, Shopify's irreversible distribution choice), **third-party sources crowding out official ones**, and one **stale API** (Instagram Basic Display, shut down in Dec 2024). The full scorecard and the fixes it suggests are in `docs/verification-log.md`.
- **Fix and re-run:** the agent now searches the provider's official docs first, with completeness and staleness rules. Instagram re-run: all three wrong claims gone. Notion re-run: wrong claims turned into flagged questions, with one regression, and it cited another participant's AI-generated guide (AI citing AI). Lesson: rules can't make up for retrieval.
## Limitations
 
- **Known issue, found in my final check before submission:** in real runs, the independent fact-check step (`Claude: fact-check`) has **not completed**. Every agent guide records `fact_check_ran: false`. The node continues on failure, so it failed silently, and the UI correctly tells readers *"The fact-check step did not run, so treat sourced claims with extra care."* The fact-check logic was verified end to end with mocked services, but not in production. Most likely cause: the same thinking-budget issue that hit the writer. Fix in progress.
- Live generation needs the n8n instance to be running and reachable (Cloudflare Tunnel).
- Probes can't confirm review requirements. Only docs can, and providers often don't publish wait times.
- Some providers' docs need JavaScript to render or block scrapers, which leads to fewer sourced claims and more unknowns (shown honestly in the guide).
- The fact-check only covers *sourced* claims (up to 40), and it can't catch **omissions**. That was the main failure in spot-checks.
- Third-party pages often outrank official docs in search. Next fix: a search restricted to the provider's own domain, plus a completeness checklist per step.
- Rate limits are basic (6 jobs per IP per hour, 3 running at once).
---
 
## Setup
 
### 1. n8n (Docker)
```bash
docker run -d --name n8n -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n
```
Open http://localhost:5678 → **Import from file** → `n8n/oauth-guide-agent.json`.
 
Create four **Header Auth** credentials, then select them on the matching nodes:
 
| Credential | Header name | Value |
|---|---|---|
| Agent webhook secret | `X-Agent-Secret` | a long random string (A) |
| Worker callback secret | `X-Callback-Secret` | a different long random string (B) |
| Anthropic API | `x-api-key` | your Anthropic key |
| Tavily API | `Authorization` | `Bearer tvly-...` |
 
Generate random strings with `openssl rand -hex 32`. Then **activate/publish** the workflow.
 
Models are set in one place: the `Normalize request` node.
 
### 2. Expose n8n for the demo
```bash
cloudflared tunnel --url http://localhost:5678
```
Use the printed `https://....trycloudflare.com/webhook/oauth-guide` as `N8N_WEBHOOK_URL`.
 
### 3. Worker + D1
```bash
cd worker
npm i -D wrangler
npx wrangler d1 create oauth-field-guide      # paste the id into wrangler.jsonc
npx wrangler d1 execute oauth-field-guide --remote --file schema.sql
npx wrangler secret put AGENT_SECRET           # string A
npx wrangler secret put CALLBACK_SECRET        # string B
# set N8N_WEBHOOK_URL in wrangler.jsonc
npx wrangler deploy
```
 
### Local development
```bash
printf 'AGENT_SECRET=A\nCALLBACK_SECRET=B\n' > .dev.vars
npx wrangler d1 execute oauth-field-guide --local --file schema.sql
npx wrangler dev --var PUBLIC_ORIGIN:http://host.docker.internal:8787
```
(`PUBLIC_ORIGIN` lets n8n inside Docker reach your local Worker for callbacks.)
 
### Editing the agent
The node code lives in `n8n/src/*.js`. After editing, run `node n8n/build-workflow.mjs` to rebuild the importable JSON.
 
### Adding a seed guide
Put `slug.json` in `worker/public/guides/` and add a summary entry to `worker/public/guides/index.json`.
 
