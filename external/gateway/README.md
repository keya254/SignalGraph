# SignalGraph Monitor Gateway (external / Dockerised)

Runs scheduled monitors and pushes **signed** events to the Forge intake web trigger.
This service holds **no Jira/Rovo credentials** — only the intake URL + source signing secret.

## Monitors
- `http_health` — HTTP(S) up/down/latency/status check. Emits `open` on failure, `recovered` on success.
- `dependency_version` — compares declared package versions to npm `latest` (or reads a `package.json` manifest URL). Emits drift signals.
- `security_scan` — basic hygiene scan (HTTPS, required security headers, cookie flags, server fingerprint, optional exposed-path probes). Emits security findings.

All monitors emit the common SignalGraph event contract (`eventId`, `source`, `signalType`, `assetId`, `environment`, `status`, `severity`, `summary`, `deduplicationKey`, `observedAt`). The Forge app owns correlation, ownership routing, impact graph, and remediation.

## Setup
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
- Use a **registered/enabled source** in the Forge app (the diagnostics trigger seeds a `simulator` source; for production create a dedicated source/key).
- `deduplicationKey` is stable per monitor+asset so repeated observations collapse into one incident (counted) in Forge; each delivery uses a unique `eventId`.
- The gateway only makes outbound HTTPS requests (to your monitored targets + npm registry + Forge intake). No inbound ports.
