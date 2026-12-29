# simple-api

To install dependencies:

```bash
bun install
```

To run:

```bash
bun run index.ts
```

This project was created using `bun init` in bun v1.1.11. [Bun](https://bun.sh) is a fast all-in-one JavaScript runtime.

## Timed puzzle challenges

The finish response includes a signed result valid for 24 hours. Only clicking
the challenge button creates a MongoDB document. The document contains the score,
time control, ordered puzzle IDs and expiration time. The API checks the 30-day
deadline on every lookup, and a TTL index removes expired documents.

Set `PUZZLE_CHALLENGE_SECRET` to a separate persistent random secret in the
server environment to allow sharing a finished result across API restarts.
By default the API generates a temporary key at startup. Already shared links
work across restarts in either configuration.

### Link previews

The client and mobile nginx containers use server-side includes on
`/challenge/:id` to insert Open Graph and Twitter metadata into the built
HTML. They resolve `api:4000` on the Compose network. Direct Vite development
servers serve the SPA without the metadata include. Rebuild `api`, `client` and
`mobile` together. The outer proxy continues to handle device redirects.

The default preview is Russian. English shares append `?lang=en`. Both
`/api/puzzles/timed/challenges/:id/meta` and `/api/puzzles/timed/challenges/:id/preview.png`
check the original expiry and puzzle availability. The API renders a 1200 × 630
PNG using the bundled Manrope font and local copies of the game artwork under
`api/assets/challenge/`. Update those copies if the client logo or magic knights
change. The in-memory cache holds up to 32 renders by language, score and time
control. No image or extra player data is written to MongoDB.
