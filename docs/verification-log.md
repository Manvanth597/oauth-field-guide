# Verification log

What we checked, what we got wrong, and what's still unverified. Fill this in as guides are generated and checked.

## Corrections found so far

| Date | Guide | What we believed | What the source says | Source |
|---|---|---|---|---|
| 2026-11-30 | GitHub | Use `http://localhost:3000/callback` for local dev | GitHub recommends `127.0.0.1` or `::1` over `localhost`, and the loopback port doesn't need to match | [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) |
| 2026-11-30 | GitHub | "GitHub: 5 minutes, no review", with nothing more to it | No review by GitHub, **but** new organizations block OAuth apps by default, so an org owner has to approve | [OAuth app access restrictions](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions) |
| 2026-11-30 | GitHub | Callback field is called "Authorization callback URL" (docs wording, used in our first draft) | The live form labels it **"Redirect URIs"**, has an "Add redirect URI" button, and an unchecked **"Allow wildcard matching"** option on each URI | Manual registration, screenshot `docs/github-register-form.png` |
| 2026-11-30 | GitHub | Refresh tokens expire after `15897600` seconds (docs example) | Manual exchange returned `refresh_token_expires_in: 15638399` (~181 vs ~184 days). The guide now says "about 6 months" instead of quoting an exact figure | Manual token exchange |
| 2026-11-30 | GitHub | (not in docs) | A bad client_id on the authorize URL gives a generic **404 page**, not an 'invalid client' error. Added as a blocker | Manual flow, screenshot `docs/github-404-bad-client-id.png` |
| 2026-11-30 | GitHub | (not in the docs page we read) | The callback URL includes an **`iss`** issuer parameter (RFC 9207) alongside `code` and `state`. Added as a nuance | Manual flow, address bar |
| 2026-11-30 | GitHub | Redirect mismatch error text unknown (blocker was 'inferred') | Trailing slash → GitHub page: **"Be careful! The redirect_uri is not associated with this application. The application might be misconfigured or could be trying to redirect you to a website you weren't expecting."** It's shown to the end user, and there's no redirect back to the app | Manual test, screenshot `docs/github-redirect-mismatch.png` |
| 2026-12-01 | GitHub | Expired-code error text unknown | Exchanging an old code returns `{"error":"bad_verification_code","error_description":"The code passed is incorrect or expired."}`. Blocker upgraded to tested | Manual token exchange |

## Manual setup attempts

### GitHub: manual OAuth flow (pending)
- [x] Registration form checked: the field is labelled "Redirect URIs", wildcard matching is off by default, "Expire user access tokens" is on by default
- [x] Registered the app, got the client ID and secret
- [ ] Consent screen screenshot
- [x] Code → token exchange worked with `curl`. Response fields: access_token, expires_in=28800, refresh_token, refresh_token_expires_in=15638399, token_type=bearer, scope=read:user
- [x] `GET /user` with the token worked (returned the account login and id)
- [x] Redirect URI mismatch (trailing slash): exact error text recorded, screenshot saved
- [x] Client secret afterwards: shown masked (last 8 chars only), can't be viewed again. Can't delete the only secret, so rotation means generate a new one first. Page shows the user count and a 'Revoke all user tokens' button

## Agent-generated guides: spot checks

| Guide | Claims checked by hand | Correct | Wrong / incomplete | Notes |
|---|---|---|---|---|
| Notion (agent run, 1 Dec 2026) | 11 | 7 | 3 | Checked against developers.notion.com authorization overview + Marketplace listing pages |
| Gmail (agent run, 1 Dec 2026) | 5 | 4 | 1 | Checked against Google's Gmail API scopes page. Every source the agent cited was third-party |
| Instagram (agent run, 1 Dec 2026) | 4 | 1 | 3 | Checked against Meta's Instagram Login docs + Basic Display shutdown notice. **The worst guide: it's built on an API that no longer exists** |
| Shopify (agent run, 1 Dec 2026) | 8 | 5 | 3 | Checked against shopify.dev distribution, App Store requirements and authorization-code-grant pages |

### Notion: what the agent got wrong

| Claim in the guide | What Notion's own docs say | Likely cause |
|---|---|---|
| Authorize URL needs client_id, redirect_uri, response_type=code, state | **`owner=user` is also required.** Without it the flow is incomplete | The fact-check only checks claims that were made, so it can't catch a missing parameter |
| "Notion publishes no timeline" for Marketplace review; 5–10 days credited to a third-party blog | Notion's own Marketplace page says **expect a response within 5–10 business days, by email** | The agent cited that very page, but probably only read its first 7,000 characters |
| Refresh tokens are an open question; "a third-party source says no" | **Yes:** the token response includes a `refresh_token`, and each refresh returns new access and refresh tokens | Weak third-party source; the official page wasn't read in full |
| (missing) | The token exchange uses **HTTP Basic auth** with client_id:client_secret. `redirect_uri` in the body is only required in some cases | Same: an omission, not a false claim |

### Notion: confirmed correct
- Installation scope is "Any workspace" or selected workspaces, and **can't be changed after creation**
- Only public connections with "Any workspace" scope can be listed on the Marketplace
- Submission path: Listings > Connections, then submit for review
- Authorize and token endpoint URLs (also probe-tested live)

### Notion: still unverified
- "New OAuth apps default to Internal; switch to Public" (third-party source only, not stated on Notion's overview page)
- Whether listing involves a security review (not on Notion's listing page)

### Product changes this suggests
1. **Rank official docs above third-party pages.** In this guide, blogs filled gaps the official page already answered.
2. **Read official pages further than 7,000 characters**, or pull out the relevant sections, since key facts sit at the end of a page.
3. **Add a completeness check, not just an accuracy check**: "Does the authorize step list every required parameter from the docs?" The fact-check can only judge claims that are there.


### Gmail
| Claim in the guide | Google's docs | Verdict |
|---|---|---|
| readonly / modify / mail.google.com are the hardest tier | All three are **Restricted** | Correct |
| gmail.send needs review (tier 3) | gmail.send is **Sensitive** | Correct. The guide's open question "sensitive or restricted? sources disagree" is settled: Sensitive |
| gmail.labels sits in the "send mail" review tier | gmail.labels is **Non-sensitive** | Wrong tier, a minor overstatement |
| Annual third-party security assessment for restricted scopes | Not confirmed: the Google support page fetched lists restricted scopes only | Unverified by me |
| Source quality | 10 sources cited, **zero from Google's own docs** (Arcserve, SecPod, blogs) | Process problem |

### Instagram
| Claim in the guide | Meta's docs | Verdict |
|---|---|---|
| Testing tier uses scopes `user_profile`, `user_media` | Those are Instagram Basic Display scopes. **Basic Display shut down on 4 Dec 2024**, and all its requests now fail | **Wrong, and a developer would build on a dead API** |
| Public tier uses `instagram_content_publish` | Current names are `instagram_business_basic`, `instagram_business_content_publish`, etc. The old names were deprecated on 27 Jan 2025 | **Wrong scope names** |
| Personal accounts aren't supported | The API is for Instagram professionals (businesses and creators) | Correct |
| "Is Basic Display still offered? Sources don't say" | It isn't | The guide flagged its own uncertainty honestly, but still built the testing tier on it |
| Source quality | Cites a **2015 Wayback Machine copy** of Instagram's developer page | Process problem: stale source accepted |

### Shopify
| Claim in the guide | Shopify's docs | Verdict |
|---|---|---|
| Custom apps skip review; public apps are reviewed | Custom distribution: approval not required. Public: approval plus App Store registration | Correct |
| Custom apps are for specific stores | Single store, one Plus organization, or development stores | Correct |
| Request only necessary scopes | Requirement 3.2 says so | Correct |
| OAuth must come before any UI | Requirement 2.3.2 says so | Correct |
| Token exchange endpoint "unverified" | POST to the shop's access_token endpoint with client_id, client_secret, code | Correct to flag it, and now resolved |
| App name "must not contain 'Shopify'" | The name must not be confusingly similar to a Shopify product. The trademark may be used only to communicate compatibility, and not in the icon or banner | **Overstated**: a nuanced rule turned into an absolute |
| Partner/App Store fees "not covered" | Public apps have a **one-time registration fee** | Resolved, and the guide missed it |
| (missing) | **"You can't change the distribution method after you select it"** | **Omission of the single most expensive mistake** |
| (missing) | HMAC verification and shop-domain validation are required on install and callback | **Omission of required security steps** |

## Patterns across all four agent guides

1. **Official docs are under-used.** Most citations come from vendors and blogs, even where the provider's own page answers the question. **Fix:** add a search restricted to the provider's own domain, and rank official pages first.
2. **Omissions are the biggest blind spot.** The fact-check judges claims that were made. It can't flag `owner=user` (Notion), HMAC checks or irreversible distribution (Shopify). **Fix:** a completeness checklist per step: required parameters, required security checks, irreversible choices.
3. **Stale knowledge gets through.** Instagram's guide used a dead API's scopes. **Fix:** reject sources older than ~18 months for API facts, and probe scope names where possible.
4. **The evidence labels mostly did their job.** Many of the errors sat next to "unknown"/"unverified" flags the agent raised itself (Basic Display, token endpoint, fees). A reader who took the labels seriously would have been warned on most of them.

## After the fix (2 Dec 2026)

Changes made to the agent in response to the spot-checks:
1. The planner names the provider's official docs domains, and the follow-up search runs **only on those domains** and returns full pages
2. Official pages are labelled `official` and ranked first. The writer must prefer them and record conflicts
3. **Completeness rules:** every required authorize/token parameter, every required security check, and every irreversible choice must appear
4. **Staleness rule:** never build steps or scopes on an API a source says is deprecated
5. Pages are read up to 12,000 characters (was 7,000)

### Instagram: re-run with the same checks
| Miss before | After |
|---|---|
| Testing tier used Basic Display scopes `user_profile`, `user_media` (API shut down Dec 2024) | **Fixed:** uses `instagram_business_basic` |
| Old scope name `instagram_content_publish` | **Fixed:** removed |
| Cited a 2015 Wayback Machine page | **Fixed:** removed. Now cites 2 official Meta reference pages (was 0) |
| — | **New:** long-lived token exchange and refresh rules, sourced from Meta's reference pages |

**Still weak:** Basic Display's shutdown is listed as an open question rather than stated. The authorize parameters and token body are still unknown because the official Instagram Login setup page wasn't retrieved. Open questions rose from 8 to 14: more honest, less complete. Approval timing still comes from third-party pages, since Meta doesn't publish it.

### Notion: re-run with the same checks
| Miss before | After |
|---|---|
| Authorize URL missing required `owner=user` | **Not fixed, but flagged** as an open question instead of presented as complete |
| Token exchange: HTTP Basic auth not stated | **Not fixed, but flagged** ("third-party says HTTP Basic, unverified") |
| Review timeline: "Notion publishes no timeline" (official page says 5–10 business days) | **Regressed:** now "Not published", with no mention of 5–10 days |
| Refresh tokens left open | **Not fixed** |

**Improved:** main source is now Notion's official "public connections" page. Exact console path (Developer connections → New connection → Authentication method: OAuth → Installable in). New blockers: the per-user page picker, and the development workspace being fixed at creation.

**New failure found: an AI agent citing another AI agent.** The guide cites `ai-agent-to-setup-integration.vercel.app/guides/notion`, which is very likely another buildathon participant's AI-generated guide. AI guides citing each other spread errors that then look sourced.

**Why the fix only half-worked:** the writer rules were fine, but **retrieval coverage** wasn't. A single official-domain search (4 results) found the public-connections page and missed the authorization page, where `owner=user`, Basic auth, refresh tokens and the review timeline are documented.

**Next fixes (not built):** one official-domain search per topic (authorize parameters, token exchange, review/listing); a blocklist or classifier for AI-generated guide sites; and a completeness check that compares the authorize step against the official parameter list.

### Verdict on the fix
Instagram: all three wrong claims gone. Notion: no wrong claims fixed outright, but three of four turned into flagged questions, with one regression. **Rules can't make up for retrieval: the agent can only be right about pages it actually read.**
