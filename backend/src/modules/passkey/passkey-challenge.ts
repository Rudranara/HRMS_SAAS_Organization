import { randomBytes } from "node:crypto";
import { sendBoundedRedisCommand } from "../../database/redis.js";
import { ApiError } from "../../utils/api-error.js";

const lifetimeMs = 120_000;
const claimLifetimeMs = 12_000;

type Ceremony = {
  id: string;
  challenge: string;
  account: string;
  userHandle?: string;
  expiresAt: number;
  claim?: string;
  claimedUntil?: number;
};

const transition = `
local action = ARGV[1]
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local raw = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
local registration = ARGV[2] == 'registration'
local separate = registration or ARGV[2] == 'discovery'
if not separate and (not raw or ttl <= 0) then return {'session'} end
local parent = raw and cjson.decode(raw) or {}
local ceremony = parent.passkey

if action == 'issue' then
  if ceremony and ceremony.expiresAt > now and ceremony.claimedUntil
     and ceremony.claimedUntil > now then return {'busy'} end
  if registration then ttl = tonumber(ARGV[5]) - now end
  if ARGV[2] == 'discovery' then ttl = tonumber(ARGV[4]) end
  local lifetime = math.min(ttl, tonumber(ARGV[4]))
  if lifetime <= 0 then return {'session'} end
  ceremony = cjson.decode(ARGV[3])
  ceremony.expiresAt = now + lifetime
  parent.passkey = ceremony
  if separate then
    redis.call('SET', KEYS[1], cjson.encode(parent), 'PX', lifetime)
  else
    redis.call('SET', KEYS[1], cjson.encode(parent), 'KEEPTTL')
  end
  return {'ok', tostring(lifetime)}
end

if not ceremony or ceremony.expiresAt <= now or ceremony.id ~= ARGV[3]
   or ceremony.account ~= ARGV[5] then return {'expired'} end

if action == 'claim' then
  if ceremony.claim then
    if ceremony.claimedUntil > now then return {'busy'} end
    return {'expired'}
  end
  ceremony.claim = ARGV[4]
  ceremony.claimedUntil = math.min(now + tonumber(ARGV[6]), ceremony.expiresAt)
  redis.call('SET', KEYS[1], cjson.encode(parent), 'KEEPTTL')
  return {'ok', cjson.encode(ceremony)}
end

if ceremony.claim ~= ARGV[4] or ceremony.claimedUntil <= now then return {'expired'} end
if action == 'consume' or separate then
  redis.call('DEL', KEYS[1])
else
  parent.passkey = nil
  redis.call('SET', KEYS[1], cjson.encode(parent), 'KEEPTTL')
end
return {'ok'}
`;

type Scope = "registration" | "authentication" | "discovery";
type Target = { key: string; scope: Scope; account: string };
type Result = ["ok" | "session" | "expired" | "busy", string?];

async function run(target: Target, action: string, ...args: string[]): Promise<Result> {
  try {
    return await sendBoundedRedisCommand<Result>([
      "EVAL", transition, "1", target.key, action, target.scope, ...args,
    ], 1000);
  } catch {
    throw new ApiError("Passkey verification is temporarily unavailable.", 503, undefined, {
      code: "PASSKEY_SERVICE_UNAVAILABLE",
    });
  }
}

function requireSuccess(state: Result[0]) {
  if (state === "ok") return;
  if (state === "session") {
    throw new ApiError("Your session expired. Sign in again to continue.", 401, undefined, { code: "PASSKEY_SESSION_REQUIRED" });
  }
  if (state === "busy") {
    throw new ApiError("A passkey verification is already in progress.", 409, undefined, { code: "PASSKEY_IN_PROGRESS" });
  }
  throw new ApiError("Start a new passkey attempt.", 410, undefined, { code: "PASSKEY_CHALLENGE_EXPIRED" });
}

export async function issuePasskeyChallenge(target: Target, challenge: string, registration?: {
  userHandle: string; sessionExpiresAt: number;
}) {
  const id = randomBytes(24).toString("base64url");
  const payload = {
    id, challenge, account: target.account, userHandle: registration?.userHandle,
  };
  const [state, timeout] = await run(target, "issue", JSON.stringify(payload), String(lifetimeMs), String(registration?.sessionExpiresAt ?? 0));
  requireSuccess(state);
  return { ceremonyId: id, timeout: Number(timeout) };
}

export async function claimPasskeyChallenge(target: Target, id: string) {
  const claim = randomBytes(24).toString("base64url");
  const [state, value] = await run(target, "claim", id, claim, target.account, String(claimLifetimeMs));
  requireSuccess(state);
  const ceremony = JSON.parse(value!) as Ceremony;
  return {
    challenge: ceremony.challenge,
    userHandle: ceremony.userHandle,
    async consume() {
      const [result] = await run(target, "consume", id, claim, target.account);
      requireSuccess(result);
    },
    async retire() {
      await run(target, "retire", id, claim, target.account);
    },
  };
}
