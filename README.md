# Text Relay — secure, temporary text transfer between devices

Send text from one device to another with a **short code**, a **QR code**, or a
**share link**. The text travels **directly between browsers over an encrypted
WebRTC DataChannel** — it is never stored on the server. Transfers are
temporary and self-expiring, with an optional one-time-use mode.

> No account required. Temporary transfers. Works across devices.

---

## How it works

```
 Device A (sender)                          Device B (receiver)
 ┌─────────────────┐    Socket.IO signaling     ┌─────────────────┐
 │  Paste text     │  join / offer / answer /   │  Scan QR, enter │
 │  Create transfer│◀─── ICE candidates ───────▶│  code, or link  │
 └────────┬────────┘                            └────────┬────────┘
          │            WebRTC DataChannel (DTLS/SCTP)     │
          └─────────────── encrypted text ───────────────▶
```

1. The sender enters text and creates a transfer. The backend stores **metadata
   only** (no text) in **MySQL** via **Drizzle ORM** and a temporary session in
   **Redis** with a TTL.
2. The sender gets a 6-character code, a QR code (encoding the share link), and a
   secure link `/r/<secure-token>`.
3. The receiver opens the link / scans the QR / enters the code.
4. The browsers negotiate a peer-to-peer connection over **WebRTC** using
   **Socket.IO** for signaling (STUN always, **TURN** when configured).
5. The text is streamed over the DataChannel (chunked to stay within SCTP message
   limits — Unicode/emoji safe). The server never sees the text.
6. On success, one-time transfers are invalidated; all transfers expire after
   their TTL (enforced by the backend, not just the UI timer).

---

## Tech stack

| Layer        | Technology |
|--------------|------------|
| Frontend     | Next.js 14, React, TypeScript, Tailwind CSS, Framer Motion, Lucide, sonner, next-themes |
| Backend      | Node.js, Fastify, TypeScript, Socket.IO |
| Transfer     | WebRTC RTCPeerConnection + DataChannel, STUN / TURN |
| Database     | MySQL (Drizzle ORM, migrations) |
| Temp state   | Redis (sessions + TTL, rate limiting) |
| Validation   | Zod |
| QR           | `qrcode` (generation), `html5-qrcode` (camera scanning) |
| Tests        | Vitest (unit/integration) + Playwright (browser e2e) |

---

## Prerequisites

- **Node.js 20+**
- **MySQL 8+** (or MariaDB 10.6+)
- **Redis 6+**

> In development, the backend gracefully falls back to in-memory stores if MySQL
> or Redis are not reachable (data does not persist across restarts and the app
> runs single-instance only — **use real MySQL/Redis for anything beyond local
> experimentation**).

---

## Quick start

```bash
# 1. Install dependencies (installs all workspaces from the repo root)
npm install

# 2. Configure environment
cp .env.example .env
#   edit .env and set MYSQL_DATABASE_URL and REDIS_URL

# 3. Create the MySQL schema (runs Drizzle migrations)
npm run db:migrate

# 4. Start the backend (Fastify + Socket.IO on :4000)
npm run dev --workspace=backend

# 5. In a second terminal, start the frontend (Next.js on :3000)
npm run dev --workspace=frontend
```

Open **http://localhost:3000**.

### Testing a transfer between two devices/browsers

1. On device A, open the app, paste text, click **Create transfer**.
2. On device B (or a private/incognito window), either:
   - scan the QR code,
   - open the share link, or
   - go to **Receive text** and type the 6-character code.
3. The connection establishes automatically and the text appears on device B with
   **Copy** and **Download TXT** actions.
4. With *Delete after first transfer* enabled (default), the link stops working
   immediately after delivery.

---

## Environment variables

See [`.env.example`](.env.example) for the full list. Key variables:

| Variable | Purpose |
|----------|---------|
| `PORT` | Backend port (default `4000`) |
| `CORS_ORIGIN` | Comma-separated allowed browser origins |
| `MYSQL_DATABASE_URL` | `mysql://user:pass@host:3306/db` |
| `REDIS_URL` | `redis://host:6379` |
| `NEXT_PUBLIC_API_URL` | Public backend URL (for Socket.IO/REST); auto-detected in dev |
| `NEXT_PUBLIC_APP_URL` | Public frontend origin used to build share links/QRs |
| `STUN_SERVER_URL` | STUN server (defaults to Google public STUN) |
| `TURN_SERVER_URL` / `TURN_USERNAME` / `TURN_PASSWORD` | TURN server for restrictive NATs |
| `MAX_TEXT_CHARS` | Max transfer size (default `50000`) |
| `DEFAULT_TTL_SECONDS` | Default transfer lifetime (default `600` = 10 min) |

---

## Database migrations

Drizzle manages the MySQL schema.

```bash
# Generate a new SQL migration after changing src/db/schema.ts
npm run db:generate

# Apply migrations to the database
npm run db:migrate
```

The `transfers` table stores **metadata only** — never the text:

```
id, transfer_code (unique), secure_token (unique), status,
one_time, text_length, created_at, expires_at (indexed), consumed_at
```

---

## WebRTC, STUN, and TURN (important for production)

- **STUN** lets peers discover their public address. It is enough on many
  networks but **not** all.
- Some networks (symmetric NAT, strict corporate firewalls) cannot connect
  peer-to-peer with STUN alone. A **TURN relay server** is required for those.
  Configure one (e.g. [coturn](https://github.com/coturn/coturn)) and set
  `TURN_SERVER_URL`, `TURN_USERNAME`, and `TURN_PASSWORD`.
- ICE servers are served to clients from `GET /api/config` and are used during
  `RTCPeerConnection` setup. Credentials are never hardcoded in the client.
- WebRTC requires **HTTPS** in production (camera access and many browser
  features are gated on secure contexts).

Example coturn entry:

```
TURN_SERVER_URL=turn:turn.example.com:3478?transport=tcp
TURN_USERNAME=relay-user
TURN_PASSWORD=strong-secret
```

---

## API overview

| Method | Route | Purpose |
|--------|-------|---------|
| `GET`  | `/health` | Liveness + DB/Redis status |
| `GET`  | `/api/config` | ICE servers, character limit, TTL options |
| `POST` | `/api/transfers` | Create a transfer (metadata only) |
| `POST` | `/api/transfers/lookup` | Resolve a 6-char code to a transfer |
| `GET`  | `/api/transfers/:token` | Resolve a secure token (share link) |
| `POST` | `/api/transfers/consume` | Finalize/consume a one-time transfer |

All responses are structured JSON; errors use appropriate HTTP status codes
(`400` validation, `404` not found, `410` expired/consumed, `429` rate limited).

### Socket.IO events

`transfer:join`, `transfer:ready`, `transfer:waiting-sender`,
`transfer:receiver-joined`, `transfer:receiver-left`, `transfer:peer-disconnected`,
`webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`, `transfer:complete`,
`transfer:cancel`, `transfer:status`, `transfer:expired`, `transfer:error`.

Events are fully typed in [`shared/index.ts`](shared/index.ts), along with the
DataChannel chunking protocol (`buildTextMessages` / `TextAssembler`).

---

## Security

- Cryptographically secure tokens and codes via Node `crypto` (`randomBytes`,
  `randomInt`) — **never `Math.random()`** and never sequential public IDs.
- 256-bit URL-safe secure token in public links; short code is a convenience
  lookup key.
- Text never touches the server; it goes over the encrypted DataChannel.
- Zod validation on every REST body and socket payload; parameterized queries
  via Drizzle.
- CORS allowlist, Helmet security headers, rate limiting (Redis-backed in prod),
  request body size limits, and Socket.IO role/presence checks.
- Backend enforces expiration and one-time consumption on every join and lookup
  (Redis TTL is a convenience, not the security boundary).
- XSS-safe React rendering; no `dangerouslySetInnerHTML`.

---

## Testing

```bash
# Backend unit + Socket.IO integration tests (Vitest)
npm test --workspace=backend

# Full browser end-to-end (requires both servers running + Playwright Chromium)
npx playwright install chromium
node e2e/playwright.e2e.cjs
```

Coverage includes: create transfer, join by code/QR/link, multiline/Unicode/emoji
text, large and oversized payloads, expiration (client countdown + backend
enforcement), one-time reuse rejection, WebRTC offer/answer/ICE relay,
invalid/malformed inputs, and rate limiting.

---

## Production deployment

- **Frontend**: deploy `frontend/` to Vercel/Netlify/any Next.js host. Set
  `NEXT_PUBLIC_API_URL` (backend) and `NEXT_PUBLIC_APP_URL` (public origin).
- **Backend**: run `backend/` on any Node 20 host (it serves both the REST API
  and Socket.IO on the same HTTP server). Ensure sticky sessions if you scale
  horizontally, and use the **Redis adapter** for Socket.IO across instances.
- **MySQL** and **Redis**: use managed services (RDS/PlanetScale, Upstash/ElastiCache).
- Terminate **TLS** at your load balancer; serve everything over **HTTPS**.
- Set `CORS_ORIGIN` to your exact frontend origin(s).
- Run `npm run db:migrate` against the production database as part of deploy.
- Provision a **TURN** server for reliable cross-network delivery.
- `GET /health` reports liveness and dependency status for load balancers.

---

## Project structure

```
text-transfer/
├── shared/                 # Shared TS types + DataChannel protocol (no build)
├── backend/
│   ├── src/
│   │   ├── db/             # Drizzle schema, migrations, Redis session store
│   │   ├── store/          # TransferStore: MySQL (Drizzle) + memory fallback
│   │   ├── routes/         # Fastify REST routes
│   │   ├── services/       # Transfer lifecycle logic
│   │   ├── validation/     # Zod schemas
│   │   ├── websocket/      # Socket.IO signaling server
│   │   ├── lib/            # crypto code/token generation
│   │   └── index.ts        # server bootstrap
│   ├── drizzle/            # generated SQL migrations
│   └── tests/              # Vitest unit + signaling integration tests
└── frontend/
    ├── app/                # Next.js App Router: /, /receive, /r/[token]
    ├── components/         # UI primitives, panels, QR, scanner
    ├── hooks/              # use-sender-transfer, use-receiver-transfer
    ├── lib/                # API client, socket, WebRTC helpers, utils
    └── styles/             # Tailwind + theme tokens
```
