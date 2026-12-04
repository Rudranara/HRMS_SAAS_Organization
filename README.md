# HRMS SaaS Organization

The Express TypeScript API uses Prisma and MySQL for account, registration, email verification, and password-recovery data. One shared node-redis client per backend process provides connectivity checks and distributed Express rate limits. Redis is required for startup, readiness, and API traffic covered by the limiters.

## Local Redis setup

From the project root, start and check the dedicated Organization Redis service.

```powershell
docker compose up -d redis
docker compose ps redis
docker compose exec -T redis redis-cli PING
```

Expect `PONG` and a healthy container named `hrms-organization-redis`. The published address is `127.0.0.1:6380`. The container's internal port is `6379`. Compose enables append-only persistence on the `redis_data` volume.

Add these values to `backend/.env` alongside the existing backend configuration. The tracked template is `backend/.env.example`.

| Variable | Local value | Validation and use |
| --- | --- | --- |
| `REDIS_URL` | `redis://127.0.0.1:6380` | Required connection URL. Use `rediss://` for TLS. The URL accepts percent-encoded credentials and an optional numeric database path. |
| `REDIS_KEY_PREFIX` | `hrms:organization:` | Required namespace of colon-terminated segments using letters, digits, underscores, or hyphens, up to 128 characters. |
| `REDIS_CONNECT_TIMEOUT_MS` | `5000` | Required socket connection timeout in milliseconds. Valid values are integers from 1 to 30000. |

Run the backend from the `backend` directory with the local MySQL instance available. On a fresh checkout, generate the Prisma client after installing dependencies.

```powershell
cd backend
npm ci
npm run db:generate -- --config prisma7.config.ts
npm run build
npm start
```

## Server lifecycle and probes

Startup validates configuration, connects to MySQL and runs `SELECT 1`, then connects to Redis and requires a `PONG` before opening the HTTP listener. Initial Redis connection attempts are capped at three within an overall deadline of three times the configured socket timeout plus 500 ms. The startup PING has its own one-second deadline. The startup-success log follows the HTTP `listening` event. A port conflict or other startup failure logs the error and exits with code 1 after closing Redis and Prisma.

After startup, node-redis reconnects with exponential backoff and jitter. Commands submitted while the connection is unavailable fail immediately, and the client queue is bounded. A periodic PING and socket inactivity timeout help the client detect a broken connection. Redis lifecycle logs include the service and event without serializing raw Redis errors or connection URLs.

The existing probes run outside the API rate limiter. These examples use the default host, port, and API prefix.

```powershell
curl.exe -i http://127.0.0.1:5001/api/v1/health
curl.exe -i http://127.0.0.1:5001/api/v1/health/ready
```

| Endpoint | HTTP status | Response |
| --- | --- | --- |
| `GET /api/v1/health` | 200 while HTTP is running | `success: true` with `data.status: "UP"`, application metadata, and uptime. |
| `GET /api/v1/health/ready` | 200 when both services respond | `success: true` with `data.status: "READY"` and `data.services.database` and `data.services.redis` both set to `"UP"`. |
| `GET /api/v1/health/ready` | 503 when a service check fails | `success: false` with `errors.database` and `errors.redis` reporting `"UP"` or `"DOWN"`. |

Readiness probes MySQL and Redis in parallel and caps the Redis PING at one second. Readiness recovers after Redis reconnects and a PING succeeds. On SIGINT or SIGTERM, the server closes the HTTP listener and gives active requests up to eight seconds to finish before closing remaining HTTP connections. It then closes Redis, stops retries, and disconnects Prisma. The full shutdown has a ten-second limit.

## Distributed rate limiting

Each policy in `backend/src/middleware/rate-limit.middleware.ts` has an independent `rate-limit-redis` store using the shared Redis client. Redis atomically increments counters and gives each one a fixed 15-minute lifetime starting with its first request. All API instances in a deployment must share the Redis database, `REDIS_KEY_PREFIX`, and the existing `EMAIL_OTP_HASH_KEY`. Counters survive API restarts for the remainder of their window.

| Policy | Endpoint under `/api/v1` | Limit per 15 minutes |
| --- | --- | --- |
| `global` | API requests except the health probes | 300 per IP |
| `sign-in` | `POST /sign-in` | 10 per IP, with successful responses refunded |
| `sign-in-account` | `POST /sign-in` | 20 per normalized email, with successful responses refunded |
| `signup` | `POST /signup/email` | 10 per IP |
| `otp-resend` | `POST /signup/email/:id/resend` | 10 per IP |
| `otp-verify` | `POST /signup/email/:id/verify` | 30 per IP |
| `forgot-password` | `POST /password-reset/email` and `POST /password-reset/email/:id/resend` | 10 per IP, shared by both routes |
| `reset-otp-verify` | `POST /password-reset/email/:id/verify` | 30 per IP |
| `reset-password` | `POST /password-reset/password` | 10 per IP |

Keys use `hrms:organization:rate-limit:<policy>:<HMAC-SHA-256>`. The digest covers an IP identifier, with IPv6 grouped by /56, or a trimmed and lowercased sign-in email. The HMAC uses a rate-limit-specific domain with the existing verification secret. Changing that secret changes bucket identifiers. The account counter applies to the submitted identifier before any account lookup. MySQL enforces OTP expiry, five verification attempts per challenge, resend cooldowns, and delivery quotas. Signup email requests still require Cloudflare Turnstile.

Exceeding a quota returns HTTP 429 with the existing error codes `API_RATE_LIMIT`, `SIGN_IN_RATE_LIMIT`, or `RESET_RATE_LIMIT`. Responses expose the draft-8 `RateLimit` and `RateLimit-Policy` headers. A 429 includes `Retry-After` and its value in the response body.

```json
{"success":false,"message":"Too many sign-in attempts. Please try again later.","code":"SIGN_IN_RATE_LIMIT","retryAfterSeconds":120}
```

Redis disconnects, command timeouts, and rejected writes return HTTP 503 with `Retry-After: 5` and `RATE_LIMIT_UNAVAILABLE`. The request does not reach its route handler. Rate-limit Redis commands have one-second deadlines. The health probes stay accessible, and readiness can report 200 if Redis answers PING while refusing writes. Alert on rate-limit HTTP 503s and monitor Redis write errors and memory as well as readiness.

```json
{"success":false,"message":"Request limits are temporarily unavailable. Please try again.","code":"RATE_LIMIT_UNAVAILABLE","retryAfterSeconds":5}
```

## Deployment security

Express uses the socket peer IP and ignores forwarding headers by default. Behind a reverse proxy, the proxy IP will share a bucket until deployment configures exact trusted proxy IPs or CIDRs. Restrict direct access to the API and have the edge overwrite client-supplied forwarding headers before using forwarded IPs. Keep blanket proxy trust disabled. [Express proxy configuration](https://expressjs.com/en/guide/behind-proxies/)

Keep plaintext passwords, raw OTPs, and authentication credentials out of Redis keys and values. Keep backend environment files out of Git. Monitor sign-in account throttles for abuse, since repeated attempts from multiple sources can temporarily block sign-in for a targeted email.

Passwordless loopback Redis is for local development only. For production, use a dedicated private endpoint, TLS with certificate verification, and a least-privilege Redis ACL user. Supply credentials through the deployment's secret manager and keep authenticated URLs out of logs. Make Redis available before rolling out the API and allow the shutdown grace period in the process supervisor.

The Compose service sets Redis to 128 MiB with `noeviction` inside a 256 MiB container and enables AOF persistence. Expiring keys bound counter lifetimes. Memory still grows with the number of distinct identifiers seen within a window. Retain `noeviction` to preserve active limits, monitor key counts and rejected writes, and load-test headroom for AOF rewrites, buffers, and fragmentation. The Redis ACL must allow the store to load and run its scripts and operate on the rate-limit key prefix. [Redis key eviction documentation](https://redis.io/docs/latest/reference/eviction/)

## Troubleshooting and verification

- For a startup failure, check `docker compose ps redis` and run the Redis CLI PING above. On Windows, verify the host mapping with `Test-NetConnection 127.0.0.1 -Port 6380`. For a production URL, verify DNS, TLS trust, and ACL permissions through the deployment environment.
- For a readiness 503, check `errors.database` and `errors.redis` to identify the unavailable service. Inspect the corresponding service logs and retry readiness after connectivity returns.
- Run the checks below from `backend` with local MySQL and the dedicated Redis service running. Both suites use isolated temporary Redis keys. Redis tests simulate disconnects, stalled replies, and OOM write responses through a local proxy.

```powershell
npm run typecheck
npm run db:validate -- --config prisma7.config.ts
npm run build
npm run test:redis
npm run test:email-verification
npm audit
```
