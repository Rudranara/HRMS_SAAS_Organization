import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { createConnection, createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import "dotenv/config";

const host = "127.0.0.1";
const redisPort = 36379;
assert.equal(new URL(process.env.REDIS_URL).href, `redis://${host}:${redisPort}`);
const databaseUrl = new URL(process.env.DATABASE_URL);
assert.equal(databaseUrl.host, `${host}:33317`, "Run against disposable MariaDB");
assert.equal(databaseUrl.pathname, "/hrms_saas_organization");

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}

async function createRedisProxy(t) {
  const sockets = new Set();
  const events = new EventEmitter();
  let connections = 0;
  let mode = "forward";
  const server = createServer((client) => {
    connections++;
    sockets.add(client);
    client.on("error", () => client.destroy());
    client.on("close", () => sockets.delete(client));

    if (mode === "reject") {
      client.destroy();
      return;
    }
    if (mode === "stall") {
      client.resume();
      return;
    }

    const upstream = createConnection(redisPort, host);
    client.on("close", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
    upstream.on("close", () => client.destroy());
    client.on("data", (data) => {
      if (mode === "rejectWrites" && data.includes("$7\r\nEVALSHA\r\n") && data.includes(":rate-limit:sign-in:")) {
        client.write("-OOM command not allowed when used memory > 'maxmemory'.\r\n");
      } else {
        upstream.write(data);
      }
    });
    upstream.on("data", (data) => {
      if (mode === "holdReplies") {
        events.emit("reply");
      } else {
        client.write(data);
      }
    });
  });

  const port = await listen(server);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(resolve));
  });

  return {
    url: `redis://${host}:${port}`,
    events,
    get connections() { return connections; },
    setMode(value) { mode = value; },
    dropConnections() {
      for (const socket of sockets) socket.destroy();
    },
  };
}

async function startBackend(t, redisUrl, redisConnectTimeout = "500", options = {}) {
  let { port } = options;
  if (port === undefined) {
    const portProbe = createServer();
    port = await listen(portProbe);
    await new Promise((resolve) => portProbe.close(resolve));
  }

  // Windows child.kill() terminates the process. Deliver the signal event via IPC.
  const signalBridge = 'process.on("message", (signal) => process.emit(signal));';
  const child = fork("dist/server.js", [], {
    silent: true,
    execArgv: ["--import", `data:text/javascript,${encodeURIComponent(signalBridge)}`],
    env: {
      ...process.env,
      HOST: host,
      PORT: String(port),
      API_PREFIX: "/api/v1",
      REDIS_URL: redisUrl,
      REDIS_CONNECT_TIMEOUT_MS: redisConnectTimeout,
      REDIS_KEY_PREFIX: options.prefix ?? process.env.REDIS_KEY_PREFIX,
      LOG_LEVEL: "info",
    },
  });
  const exited = once(child, "close");
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => { logs += chunk; });
  }
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  });

  return {
    child,
    exited,
    get logs() { return logs; },
    probe: (path = "") => fetch(`http://${host}:${port}/api/v1/health${path}`, {
      signal: AbortSignal.timeout(2500),
    }),
    request: (path, options = {}) => fetch(`http://${host}:${port}/api/v1${path}`, {
      signal: AbortSignal.timeout(4000),
      ...options,
    }),
  };
}

async function waitForProbe(backend, path, status) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const response = await backend.probe(path).catch(() => undefined);
    if (response?.status === status) return response.json();
    await response?.body?.cancel();
    await delay(50);
  }
  assert.fail(`Health probe ${path} did not return ${status}`);
}

async function rateLimitFixture(t) {
  const prefix = `hrms:test:rate-limit:${randomUUID()}:`;
  const { connectRedis, redis, disconnectRedis } = await import("../dist/database/redis.js");
  await connectRedis();
  async function findKeys(policy = "*") {
    const keys = [];
    const match = policy === "*" ? `${prefix}rate-limit:*` : `${prefix}rate-limit:${policy}:*`;
    for await (const batch of redis.scanIterator({ MATCH: match })) keys.push(...batch);
    return keys;
  }
  t.after(async () => {
    try {
      const keys = await findKeys();
      if (keys.length) await redis.del(keys);
    } finally {
      disconnectRedis();
    }
  });
  return { prefix, redis, findKeys };
}

function post(backend, path, body, headers = {}) {
  return backend.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function expectThrottled(response, code, policy) {
  assert.equal(response.status, 429);
  const retry = Number(response.headers.get("Retry-After"));
  assert.ok(retry > 0 && retry <= 900);
  assert.ok(response.headers.get("RateLimit")?.includes(`"${policy}"; r=0`));
  assert.ok(response.headers.get("RateLimit-Policy")?.includes(`"${policy}"; q=`));
  assert.deepEqual(await response.json(), {
    success: false,
    message: {
      API_RATE_LIMIT: "Too many requests. Please try again later.",
      SIGN_IN_RATE_LIMIT: "Too many sign-in attempts. Please try again later.",
    }[code],
    code,
    retryAfterSeconds: retry,
  });
}

test("accepts TLS URLs and rejects invalid Redis configuration without logging credentials", () => {
  function validate(overrides) {
    return spawnSync(process.execPath, ["--input-type=module", "-e", 'import "./dist/config/env.js"'], {
      env: { ...process.env, ...overrides },
      encoding: "utf8",
      timeout: 5000,
    });
  }

  assert.equal(validate({ REDIS_URL: "rediss://fixture-user:fixture%3Asecret@redis.example:6380/0" }).status, 0);
  const invalid = validate({
    REDIS_URL: "https://fixture-user:fixture-secret@redis.example",
    REDIS_KEY_PREFIX: "missing-trailing-colon",
    REDIS_CONNECT_TIMEOUT_MS: "0",
  });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /REDIS_URL/);
  assert.match(invalid.stderr, /REDIS_KEY_PREFIX/);
  assert.match(invalid.stderr, /REDIS_CONNECT_TIMEOUT_MS/);
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /fixture-user|fixture-secret/);
});

test("connects once and supports PING, SET, GET, TTL, and DEL", { timeout: 10000 }, async () => {
  const { redis, redisKey, connectRedis, disconnectRedis, checkRedisConnection } =
    await import("../dist/database/redis.js");
  const key = redisKey("test", randomUUID());
  let created = false;
  try {
    const connecting = connectRedis();
    assert.equal(connectRedis(), connecting);
    await connecting;
    const clientId = await redis.clientId();
    await Promise.all([connectRedis(), connectRedis(), checkRedisConnection()]);
    assert.equal(await redis.clientId(), clientId);

    assert.equal(await redis.set(key, "integration-test", { NX: true, EX: 30 }), "OK");
    created = true;
    assert.equal(await redis.get(key), "integration-test");
    const ttl = await redis.ttl(key);
    assert.ok(ttl > 0 && ttl <= 30);
  } finally {
    try {
      if (created) {
        assert.equal(await redis.del(key), 1);
        assert.equal(await redis.get(key), null);
      }
    } finally {
      disconnectRedis();
    }
  }
  await assert.rejects(redis.ping(), { message: "The client is closed" });
});

test("starts the production entry point on the dedicated Redis service and handles SIGINT", { timeout: 10000 }, async (t) => {
  const backend = await startBackend(t, process.env.REDIS_URL, process.env.REDIS_CONNECT_TIMEOUT_MS);
  const readiness = await waitForProbe(backend, "/ready", 200);
  assert.equal(readiness.success, true);
  assert.equal(readiness.data.status, "READY");
  assert.deepEqual(readiness.data.services, { database: "UP", redis: "UP" });
  backend.child.send("SIGINT");
  assert.deepEqual(await backend.exited, [0, null]);
});

test("serves probes, recovers readiness after reconnect, and drains HTTP before closing Redis and MySQL", { timeout: 20000 }, async (t) => {
  const proxy = await createRedisProxy(t);
  const backend = await startBackend(t, proxy.url);
  assert.deepEqual((await waitForProbe(backend, "/ready", 200)).data.services, {
    database: "UP",
    redis: "UP",
  });
  assert.equal(proxy.connections, 1);

  proxy.setMode("reject");
  proxy.dropConnections();
  const unavailable = await waitForProbe(backend, "/ready", 503);
  assert.deepEqual(unavailable.errors, { database: "UP", redis: "DOWN" });
  assert.equal((await waitForProbe(backend, "", 200)).data.status, "UP");

  proxy.setMode("forward");
  await waitForProbe(backend, "/ready", 200);
  const connectionCount = proxy.connections;
  await Promise.all(Array.from({ length: 5 }, () => waitForProbe(backend, "/ready", 200)));
  assert.equal(proxy.connections, connectionCount);

  proxy.setMode("holdReplies");
  const reply = once(proxy.events, "reply", { signal: AbortSignal.timeout(2500) });
  const pending = backend.probe("/ready");
  // Observe rejection even if the proxy never receives a reply.
  void pending.catch(() => {});
  await reply;
  backend.child.send("SIGTERM");
  const response = await pending;
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).errors, { database: "UP", redis: "DOWN" });
  assert.deepEqual(await backend.exited, [0, null]);
  assert.match(backend.logs, /Graceful shutdown initiated[^\n]*\r?\n[^]*Redis connection closed[^\n]*\r?\n[^]*Database disconnected successfully/);
});

test("stops startup after three refused Redis handshakes", { timeout: 10000 }, async (t) => {
  const proxy = await createRedisProxy(t);
  proxy.setMode("reject");
  const backend = await startBackend(t, proxy.url);
  assert.deepEqual(await backend.exited, [1, null]);
  assert.equal(proxy.connections, 3);
  assert.match(backend.logs, /Redis startup check failed/);
  assert.match(backend.logs, /Database disconnected successfully/);
  assert.doesNotMatch(backend.logs, /Organization server started successfully/);
});

test("bounds a stalled Redis handshake and keeps credentials out of logs", { timeout: 10000 }, async (t) => {
  const proxy = await createRedisProxy(t);
  proxy.setMode("stall");
  const redisUrl = new URL(proxy.url);
  redisUrl.username = "fixture-redis-user";
  redisUrl.password = "fixture-redis-secret";
  const backend = await startBackend(t, redisUrl.href);
  assert.deepEqual(await backend.exited, [1, null]);
  assert.match(backend.logs, /Redis startup check failed/);
  assert.doesNotMatch(backend.logs, /fixture-redis-|rediss?:\/\//);
});

test("shares expiring counters across instances and restarts, and ignores spoofed IP headers", { timeout: 30000 }, async (t) => {
  const { prefix, redis, findKeys } = await rateLimitFixture(t);
  const first = await startBackend(t, process.env.REDIS_URL, "500", { prefix });
  const second = await startBackend(t, process.env.REDIS_URL, "500", { prefix });
  await Promise.all([waitForProbe(first, "/ready", 200), waitForProbe(second, "/ready", 200)]);

  const email = `rl-${randomUUID()}@example.com`;
  const signIn = (backend, attempt) => post(backend, "/sign-in", { email, password: "" }, {
    "X-Forwarded-For": `203.0.113.${attempt}`,
    Forwarded: `for=198.51.100.${attempt}`,
    "CF-Connecting-IP": `192.0.2.${attempt}`,
  });
  const attempts = await Promise.all(Array.from({ length: 10 }, (_, index) =>
    signIn(index % 2 ? first : second, index + 1)));
  assert.ok(attempts.every((response) => response.status === 422));
  await Promise.all(attempts.map((response) => response.body.cancel()));
  await expectThrottled(await signIn(first, 11), "SIGN_IN_RATE_LIMIT", "sign-in");

  const [ipKey] = await findKeys("sign-in");
  assert.equal((await findKeys("sign-in")).length, 1);
  assert.match(ipKey, /:[a-f0-9]{64}$/);
  assert.equal(await redis.get(ipKey), "11");
  assert.ok((await redis.pTTL(ipKey)) > 0);
  assert.ok((await redis.pTTL(ipKey)) <= 900_000);

  assert.equal((await post(second, "/signup/email", {})).status, 422);
  assert.equal((await post(second, "/password-reset/email", {})).status, 422);
  assert.equal((await post(second, "/password-reset/email/invalid/resend", {})).status, 422);
  const [resetKey] = await findKeys("forgot-password");
  assert.equal(await redis.get(resetKey), "2");
  assert.equal((await findKeys("signup")).length, 1);

  first.child.send("SIGTERM");
  assert.deepEqual(await first.exited, [0, null]);
  const restarted = await startBackend(t, process.env.REDIS_URL, "500", { prefix });
  await waitForProbe(restarted, "/ready", 200);
  await expectThrottled(await signIn(restarted, 12), "SIGN_IN_RATE_LIMIT", "sign-in");

  await redis.pExpire(ipKey, 100);
  await delay(160);
  assert.equal(await redis.exists(ipKey), 0);
  assert.equal((await signIn(restarted, 13)).status, 422);

  const [accountKey] = await findKeys("sign-in-account");
  assert.equal((await findKeys("sign-in-account")).length, 1);
  assert.match(accountKey, /:[a-f0-9]{64}$/);
  await redis.set(accountKey, "20", { KEEPTTL: true });
  await expectThrottled(await post(second, "/sign-in", { email: `  ${email.toUpperCase()}  `, password: "" }),
    "SIGN_IN_RATE_LIMIT", "sign-in-account");
  assert.equal((await post(second, "/sign-in", { email: "different@example.com", password: "" })).status, 422);

  const [globalKey] = await findKeys("global");
  await redis.set(globalKey, "300", { KEEPTTL: true });
  await expectThrottled(await second.request("/unmatched"), "API_RATE_LIMIT", "global");
  await waitForProbe(second, "", 200);
  await waitForProbe(second, "/ready", 200);
});

test("fails closed on Redis disconnect, command timeout, and Redis OOM writes", { timeout: 20000 }, async (t) => {
  const { prefix } = await rateLimitFixture(t);
  const proxy = await createRedisProxy(t);
  const backend = await startBackend(t, proxy.url, "500", { prefix });
  await waitForProbe(backend, "/ready", 200);
  assert.equal((await post(backend, "/sign-in", {})).status, 422);

  async function expectUnavailable() {
    const response = await post(backend, "/sign-in", {});
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), "5");
    assert.deepEqual(await response.json(), {
      success: false,
      message: "Request limits are temporarily unavailable. Please try again.",
      code: "RATE_LIMIT_UNAVAILABLE",
      retryAfterSeconds: 5,
    });
  }
  proxy.setMode("rejectWrites");
  await expectUnavailable();
  await waitForProbe(backend, "/ready", 200);
  assert.doesNotMatch(backend.logs, /maxmemory|EVALSHA/);

  proxy.setMode("holdReplies");
  await expectUnavailable();
  proxy.setMode("reject");
  proxy.dropConnections();
  await waitForProbe(backend, "/ready", 503);
  await expectUnavailable();
  await waitForProbe(backend, "", 200);

  proxy.setMode("forward");
  await waitForProbe(backend, "/ready", 200);
  assert.equal((await post(backend, "/sign-in", {})).status, 422);
});

test("logs a port conflict without announcing startup and cleans up dependencies", { timeout: 10000 }, async (t) => {
  const listener = createServer();
  const port = await listen(listener);
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  const backend = await startBackend(t, process.env.REDIS_URL, "500", { port });
  assert.deepEqual(await backend.exited, [1, null]);
  assert.match(backend.logs, /EADDRINUSE/);
  assert.match(backend.logs, /Application startup failed/);
  assert.doesNotMatch(backend.logs, /Organization server started successfully/);
  assert.match(backend.logs, /Redis connection closed/);
  assert.match(backend.logs, /Database disconnected successfully/);
});
