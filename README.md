# Flicksy

Five friends. One film. Three minutes. A shared room where everyone votes privately on the same short deck and Flicksy recommends the film nobody refuses.

Start with CLAUDE.md (what to build), BUILD_STATUS.md (where it stands), DECISIONS.md and INFRASTRUCTURE.md.

## Run it locally

Needs Node 24 and PostgreSQL 17 (`brew install postgresql@17 && brew services start postgresql@17`).

```bash
createdb flicksy_dev && createdb flicksy_test && createdb flicksy_e2e
cp .env.example .env.local
npm install
npm run db:migrate
npm run build && npm run start
```

Open http://localhost:3000.

## Two-browser demo

1. In a normal browser window open http://localhost:3000, type a name, press **Start a movie night**.
2. Copy the invite link. Open it in a private/incognito window (a separate browser identity) and press **Join**.
3. Back in the first window press **Start voting**. Vote in both windows and press **Finish voting**.
4. Both windows show the same pick. Only the first window (host) can press **We're watching this**.

## Checks

```bash
npm test            # unit + service tests against flicksy_test
npm run test:e2e    # Playwright, separate browser contexts, production build
npm run lint && npm run typecheck && npm run format:check
```
