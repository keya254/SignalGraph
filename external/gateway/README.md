# SignalGraph Monitor Gateway (external / Dockerised)

Optional, customer-self-hosted probe for teams that want SignalGraph to run its own checks. It runs
scheduled monitors and pushes **signed** events to the Forge intake web trigger. SignalGraph's default
is to connect existing tools (Alertmanager and Grafana adapters are implemented in the Forge app);
this gateway is not required to use the Jira app. It holds **no Jira/Rovo credentials** — only the
intake URL + source signing secret.

## Monitors
- `http_health` — HTTP(S) up/down/latency/status check. Emits `open` on failure, `recovered` on success.
- `dependency_version` — compares declared package versions to npm `latest` (or reads a `package.json` manifest URL). It does not query vulnerability advisories or assess exploitability.
- `security_scan` — basic HTTP hygiene (HTTPS, required security headers, cookie flags, server fingerprint, optional configured path checks); not a penetration test, breach detector, or CVE scanner.

All monitors emit the common SignalGraph event contract (`eventId`, `source`, `signalType`, `assetId`, `environment`, `status`, `severity`, `summary`, `deduplicationKey`, `observedAt`). The Forge app owns correlation, ownership routing, impact graph, and remediation.

## Reliability and security
- **Durable spool:** each event is written to a bounded JSON spool (`SG_DATA_DIR/spool.json`) before
  any delivery attempt. On restart the same `eventId` is retried and Forge answers `200` for the exact
  retry, so a crash cannot lose or duplicate an event.
- **Retry/backoff/dead-letter:** retryable failures use exponential backoff with jitter
  (`SG_BACKOFF_BASE_MS`/`SG_BACKOFF_MAX_MS` (delivery timeout defaults to 60s because Forge intake may process Jira work inline)) up to `SG_DELIVERY_MAX_ATTEMPTS`. Non-retryable 4xx and
  exhausted retries append the record to `SG_DATA_DIR/dead-letter.jsonl`. The spool is capped by
  `SG_SPOOL_MAX_RECORDS`/`SG_SPOOL_MAX_AGE_SECONDS`; overflow/expired records are dead-lettered.
- **No overlapping ticks:** each monitor schedules its next run after the current run finishes, with a
  running guard per monitor.
- **State transitions only:** `SG_HEARTBEAT_SECONDS` (default 6h, `0` disables) emits unchanged
  status at most that often. Per-monitor `heartbeatSeconds` overrides it.
- **SSRF guard:** every monitor target (including redirects and exposed paths) must be http(s), have no
  embedded credentials, and pass the host allowlist. Private/loopback/link-local targets require
  explicit `allowPrivateNetwork: true`; cloud metadata endpoints are always blocked. Redirects are
  not followed unless `followRedirects` is set, and https-to-http downgrades are rejected.
- **Bounded I/O:** `timeoutMs`, `maxResponseBytes`, `maxRedirects` and a delivery response cap limit
  time and memory. Monitor evidence never stores response bodies or full headers.
- **Validated config:** every monitor is parsed with Zod at startup; invalid config exits with a
  `config_invalid` error naming the field.

## Setup (operator-managed today)
```bash
cd external/gateway
cp .env.example .env
cp config/monitors.example.json config/monitors.json
# edit .env (SG_INTAKE_URL, SG_SOURCE_ID, SG_KEY_ID, SG_SECRET_BASE64)
# edit config/monitors.json
docker compose up --build -d
docker compose logs -f
```

The Compose file mounts `./data:/app/data` for the spool, monitor state and dead-letter log. Keep that
volume across restarts; back it up or clear it deliberately.

## Local (no Docker)
```bash
cd external/gateway
npm install
SG_CONFIG_PATH=./config/monitors.json node --env-file=.env src/index.js
```

## Verify
```bash
npm run check      # syntax check all modules
npm test           # config/SSRF/spool/state/backoff/delivery tests
npm run test:sign  # signing contract matches the Forge verifier
```

## Operator instructions
- Use a **registered/enabled source** in the Forge app (**Sources & mappings** tab). Create a
  `generic` source, copy its secret once, and provide it through `SG_SECRET_BASE64`.
- Inspect delivery health in Forge (**Sources & mappings → Processing health**).
- If events stop delivering, inspect `data/dead-letter.jsonl` and the gateway logs (`delivery_retry`,
  `delivery_dead_letter`). Fix the target/config or source credential first. Dead-lettered entries are
  **not auto-replayed**; after fixing the cause, replay them deliberately (below) or wait for the next
  scheduled observation. Pending spool entries retry automatically on restart.
- **Replay dead letters:** stop the gateway first (the replay rewrites the dead-letter file), then:
  ```bash
  node --env-file=.env src/replay.js --list                  # inspect ids/reasons (no secrets, no delivery)
  node --env-file=.env src/replay.js --dry-run               # show what would be sent
  node --env-file=.env src/replay.js                         # deliver all, remove successes from the file
  node --env-file=.env src/replay.js --event-id <eventId>    # deliver just one entry
  ```
  Replay sends the original event with its stable `eventId` and a fresh signature, so Forge treats an
  exact re-delivery as a duplicate (200) rather than a second incident. Failed entries stay in the file;
  malformed lines are skipped and counted. Uses the same `SG_INTAKE_URL`/`SG_SOURCE_ID`/`SG_KEY_ID`/
  `SG_SECRET_BASE64`/`SG_DEAD_LETTER_PATH` env as the gateway.
- `deduplicationKey` is stable per monitor+asset so repeated observations collapse into one incident
  (counted) in Forge; each distinct observation uses a unique `eventId`.
- The gateway only makes outbound requests (to your monitored targets + npm registry + Forge intake).
  No inbound ports.
- Put this container inside the customer's private network when probing private services (set
  `allowPrivateNetwork: true` and a narrow `allowHosts` list). A gateway inside that network cannot
  establish public reachability from outside it; use a separately located probe for that requirement.
- Use a secret manager or Docker/Kubernetes secrets for production rather than committing `.env`.
  Restrict probe destinations to systems the operator is authorized to test.

## Limits
- Docker Compose config, image build/start, a local signed delivery (including a restart retry with
  the same event ID) and **delivery to a live deployed Forge intake** (`AQF-43`, 202) were validated on
  2026-12-07. Delivery timeout defaults to 60s because Forge may process Jira work inline.
- Dead-letter replay (`src/replay.js`) is implemented and unit/local-stub tested (10 gateway tests);
  it has not been exercised against a live dead-lettered entry on a deployed Forge intake. Inspect
  with `--list`, preview with `--dry-run`, and stop the gateway before a real replay.
- `security_scan` is basic hygiene only; `dependency_version` compares versions, not vulnerability
  advisories.
