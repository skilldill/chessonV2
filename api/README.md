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
