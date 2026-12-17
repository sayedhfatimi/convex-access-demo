# convex-access demo

A live demo of [`@sayedhfatimi/convex-access`](https://www.npmjs.com/package/@sayedhfatimi/convex-access), a Convex component for scopes, roles, invitations, time-limited grants and an audit trail, with any sign-in you already use.

Try it at [demo.convex-access.dev](https://demo.convex-access.dev). The component's docs are at [convex-access.dev](https://convex-access.dev), and its source is on [GitHub](https://github.com/sayedhfatimi/convex-access).

## What the demo shows

The page puts two signed-in people, Person A and Person B, side by side (stacked on a narrow screen). Each pane has its own real Convex Auth session, so you can drive both yourself, or open the page in a second browser. Every panel sits beside an excerpt of the demo's own source.

- **Scopes and ownership.** A creates a workspace. The server mints its id, and A becomes its owner with the `admin` role.
- **Invitations.** A invites B with a role, bound to the bearer of the token, expiring in 15 minutes, optionally carrying a time-limited grant instead of a membership. The raw token appears once. B peeks and accepts, and A sees the invitation list and can revoke.
- **Roles and permissions, live.** Each pane shows `access.permissions` for the workspace, and a shared board of cards gives them something to act on. Buttons are never disabled for lack of permission: a refused click shows the server's own `FORBIDDEN`, so enforcement is visibly on the server. A can change B's role, suspend, resume or remove B, and transfer ownership. B can leave. B's pane changes the moment A acts.
- **Time-limited grants.** A opens an `admin` grant for B for 1, 2 or 5 minutes. Both panes count down to its exact expiry, the component's scheduled job closes it at that instant, B's permissions drop on their own, and the audit trail records `grant.expired` by `system:expiry`. A workspace B reaches by a grant alone appears in B's list through `access.myGrants`. The `temporary` grant kind is declared `delegate: false`, so B can't use the grant to invite, assign, resume or open grants: it can't turn into lasting access for a second account. B can still remove access (revoke, suspend, close grants) and moderate cards.
- **Audit trail.** A live, paginated list for the workspace.

The page also lists what a demo with one sign-in method cannot show (step-up with `freshWithin`, email-bound invitations, staff reach and issuer locking, machine callers, erasure) and why, with links to the docs.

## Sign-in

Sign-in is Convex Auth 2.1.0 with username and password, the only built-in method that needs no outside service. "Sign in as a new person" generates a random username and password in the browser, signs up, and keeps neither: the session in local storage is the only way back. The app exports no password sign-in and no password change, so there is no password to guess. A session cannot outlive the 24-hour retention.

The demo needs no secrets and no environment variables. Convex Auth 2.x signs its tokens with the deployment's own key, and the demo's policy trusts that issuer.

## Limits and retention

The demo is open to strangers, so it is built to do very little with what they type.

- **No visitor text is ever shown.** Names, card labels and grant reasons come from fixed server-side lists, by index.
- **The caller comes from the sign-in only.** No function takes a caller, actor, issuer, scope kind or audit text as an argument. A target person is accepted only when already a member of the workspace.
- **Rate limits.** Sign-ups: one every 3 seconds in bursts of 10, and 1,000 a day. Writes: 30 a minute per person, in bursts of 15. New workspaces: 500 a day. Daily windows reset at 00:00 UTC. A refused write spends no shared budget.
- **Caps.** A person owns up to 3 workspaces. A workspace holds up to 6 members, 5 open invitations, 3 open grants and 30 cards.
- **People and their data are deleted 24 hours after sign-up.** A cron that runs every 5 minutes erases each person older than that: their workspaces, memberships and grants, Convex Auth sessions, username, profile and write-limit state. A second cron, also every 5 minutes, purges audit entries 24 hours after they were written. Those entries are pseudonymised when their person is erased, so they can outlive sign-up by up to about 48 hours. Add up to 5 minutes of cron lag to either.
- No cookies, no analytics, no web fonts and no third-party requests. The page talks only to the Convex deployment.

## Sign-in abuse notes

None of these blocks the demo. They are the trade-offs of an anonymous, open sign-up.

1. **Sign-ups are anonymous.** Anyone can call the sign-up function directly, and Convex functions see no IP, so the only brakes are the global limits. An abuser can use up the daily sign-up budget and turn everyone else away until 00:00 UTC. A page-level firewall would not help, because those calls go straight to Convex. The fix would be a cheap proof of work or a challenge token verified before sign-up. It is not built.
2. **One account can use up the workspace budget.** The 500 a day for new workspaces is global. A single account alternating create and remove at the write limit (30 a minute) uses all of it in about 35 minutes, and everyone else is refused until 00:00 UTC. Like sign-ups, it needs a per-caller identity the demo does not have.
3. **Convex Auth leaves a little residue.** 2.1.0 has no API to delete a password row or the core's created-user row, so each sign-up leaves two small rows. The username, sessions and the demo's own rows are deleted. The daily sign-up limit bounds it.
4. **Hashing cost.** Sign-up hashes the password in the mutation. The demo's own check runs first and can refuse, so a refused sign-up costs only validation and one lookup.
5. **No password sign-in is exported**, so the password component's per-user throttle cannot be used to lock a known account.
6. **Queries cannot be rate-limited.** Every public query is bounded by an index range with a cap or by pagination, and looking up an invitation needs a 256-bit token.

## Run it yourself

You need [Bun](https://bun.sh). No account, key or environment variable is needed: the backend runs locally.

```sh
bun install
bun run dev:backend
```

`bun run dev:backend` starts a local Convex backend (`CONVEX_AGENT_MODE=anonymous bunx --bun convex dev`) and writes `.env.local` with `VITE_CONVEX_URL` for the page. In a second terminal start the page:

```sh
bun run dev
```

`bun run check` runs Biome, the type checks for the app and for `convex/`, and the tests.

## The component

The demo installs `@sayedhfatimi/convex-access` from npm (`^0.1.3`, for `myGrants`, `expiresAt` in `permissions` and `delegate: false`). Until 0.1.0 was published it ran on a packed tarball of the component's `main`; that tarball is gone.

## Deploy

The site is a static Vite build served by a Cloudflare Worker (`convex-access-demo`, assets only: `wrangler.jsonc`), and Convex deploys with it. `.github/workflows/deploy.yml` runs `bunx convex deploy --cmd 'bun run build' --cmd-url-env-var-name VITE_CONVEX_URL`, so each deploy ships the backend first and builds the page against it, then `bunx wrangler deploy` uploads `dist/`.

- **Trigger:** a push to `main` deploys only when the repository variable `AUTO_DEPLOY` is `true`; otherwise the run deploys nothing and says so in a warning. Running the workflow by hand from `main` always deploys.
- **Secrets:** `CONVEX_DEPLOY_KEY` (a production deploy key from the Convex dashboard) and `CLOUDFLARE_API_TOKEN` are secrets of the GitHub environment `cloudflare-production`, which admits only `main`. `CLOUDFLARE_ACCOUNT_ID` is a repository variable.
- **Headers:** the response headers (`Referrer-Policy`, `X-Content-Type-Options` and the Content Security Policy) are in `public/_headers`, which the build copies into `dist/`; `src/headers.test.ts` checks them.
- **Preview:** `.github/workflows/preview.yml` (run by hand from `main`) builds against the production Convex URL (the repository variable `CONVEX_URL`) and uploads a version to `https://preview-convex-access-demo.sayedhfatimi.workers.dev/` without touching the live demo. It talks to production Convex, so sign-ups there are real.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
