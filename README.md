# Pak Brent Trivia

A Vercel-ready, live multiplayer trivia game built from all 18 supplied Pak Brent facts.

## What players get

- A six-character room code, shareable phone link, and QR code
- A name and icon profile for every player
- Synchronized 10, 15, 20, or 30-second question timers
- Server-validated answers (the browser does not receive answers early)
- Speed bonuses, streak bonuses, live rankings, a podium, and rematches
- An answer reveal after every question and a complete answer sheet at the end
- Responsive phone, tablet, and desktop layouts

## Deploy to Vercel

1. Import the `pak-brent-trivia` directory as a new Vercel project.
2. In the project’s **Storage** tab, create or connect an **Upstash Redis** database from the Vercel Marketplace.
3. Confirm that Vercel added `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the project. The older `KV_REST_API_URL` / `KV_REST_API_TOKEN` names are also supported.
4. Deploy (or redeploy after attaching the database).

There is no database schema or migration to run. Rooms expire automatically after 24 hours.

## Local development

Install dependencies:

```bash
npm install
```

For the complete app, including the local serverless API:

```bash
npm run dev:full
```

The API uses an in-memory store outside Vercel when Redis credentials are absent. To test persistence locally, copy `.env.example` to `.env.local` and add an Upstash REST URL and token.

For client-only visual work, use `npm run dev`. Create/join actions require the full development command.

## Verification

```bash
npm test
npm run build
npm audit
```

The test suite covers all 18 answers, timing phases, scoring, duplicate-answer protection, hidden in-round scores, two-phone room joins, answer reveal, and final results.
