# SignalGraph Monitor Gateway (external / Dockerised)

Optional, customer-self-hosted probe for teams that want SignalGraph to run its own checks. It runs
scheduled monitors and pushes **signed** events to the Forge intake web trigger. SignalGraph's
planned default is to connect existing tools (such as Alertmanager, Grafana, CI or scanners)
through provider-specific adapters once implemented; those adapters are not currently shipped. This
gateway is not required to use the Jira app. The gateway holds **no
Jira/Rovo credentials** — only the intake URL + source signing secret.

## Monitors
- `http_health` — HTTP(S) up/down/latency/status check. Emits `open` on failure, `recovered` on success.
- `dependency_version` — compares declared package versions to npm `latest` (or reads a `package.json` manifest URL). It does not query vulnerability advisories or assess exploitability.
- `security_scan` — basic HTTP hygiene (HTTPS, required security headers, cookie flags, server fingerprint, optional configured path checks); not a penetration test, breach detector, or CVE scanner.

All monitors emit the common SignalGraph event contract (`eventId`, `source`, `signalType`, `assetId`, `environment`, `status`, `severity`, `summary`, `deduplicationKey`, `observedAt`). The Forge app owns correlation, ownership routing, impact graph, and remediation.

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

## Local (no Docker)
```bash
cd external/gateway
SG_CONFIG_PATH=./config/monitors.json node --env-file=.env src/index.js
```

## Verify signing contract
```bash
npm run test:sign
```

## Notes
- Use a **registered/enabled source** in the Forge app. The current customer-facing admin UI does not yet create or rotate sources; an operator must provision the source and securely transfer its secret. The diagnostics trigger's `simulator` source is for demos only.
- `deduplicationKey` is stable per monitor+asset so repeated observations collapse into one incident (counted) in Forge; each delivery uses a unique `eventId`.
- The gateway only makes outbound HTTPS requests (to your monitored targets + npm registry + Forge intake). No inbound ports.
- Put this container inside the customer's private network when probing private services. A gateway inside that network cannot establish public reachability from outside it; use a separately located probe for that requirement.
- Use a secret manager or Docker/Kubernetes secrets for production rather than committing `.env`. Restrict probe destinations to systems the operator is authorized to test.
- The current gateway has no durable local retry spool/dead-letter interface or admin screen. Validate Docker startup and end-to-end delivery in a customer-like environment before relying on it for production alerting.
