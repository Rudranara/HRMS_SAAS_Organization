import { sendBoundedRedisCommand } from "../../database/redis.js";
import { ApiError } from "../../utils/api-error.js";
import type { SmsSubmission } from "./digital-sms.js";

const validityMs = 10 * 60_000;
const cooldownMs = 30_000;
const minimumSendWindowMs = 11_000;
const sendLimit = 3;
const attemptLimit = 5;

type Delivery = "idle" | "sending" | SmsSubmission;
type OperationResult = ["status" | "reserved" | "expired" | "invalid" | "exhausted" | "empty" | "verified" | "collision", Delivery, number, number, number];

const transition = `
local raw = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if not raw or ttl <= 0 then return {'expired', 'idle', 0, 0, 0} end

local challenge = cjson.decode(raw)
local sms = challenge.sms or {attempts = 0, sends = 0, resendAt = 0, delivery = 'idle'}
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local validity = tonumber(ARGV[2])
local cooldown = tonumber(ARGV[3])
local minimumWindow = tonumber(ARGV[4])
local maxSends = tonumber(ARGV[5])
local maxAttempts = tonumber(ARGV[6])

local function save()
  challenge.sms = sms
  redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
end

local function view(result)
  local canVerify = sms.attempts < maxAttempts and sms.active and sms.active.expiresAt > now
  local canResend = sms.sends < maxSends and sms.attempts < maxAttempts and ttl > minimumWindow
  return {result, sms.delivery, math.max(0, math.ceil((sms.resendAt - now) / 1000)),
    canVerify and 1 or 0, canResend and 1 or 0}
end

local action = ARGV[1]
if action == 'reserve' then
  local digest = ARGV[7]
  local resend = ARGV[8] == 'true'
  if sms.attempts >= maxAttempts then return view('exhausted') end
  if (not resend and sms.sends > 0) or now < sms.resendAt or sms.sends >= maxSends then
    return view('status')
  end
  if ttl <= minimumWindow then
    if sms.active and sms.active.expiresAt > now then return view('status') end
    return view('expired')
  end
  sms.usedDigests = sms.usedDigests or {}
  for _, previous in ipairs(sms.usedDigests) do
    if previous == digest then return view('collision') end
  end
  table.insert(sms.usedDigests, digest)
  sms.candidate = {id = ARGV[9], digest = digest, expiresAt = now + math.min(ttl, validity)}
  sms.sends = sms.sends + 1
  sms.resendAt = now + cooldown
  sms.delivery = 'sending'
  save()
  return view('reserved')
end

if action == 'finish' then
  if not sms.candidate or sms.candidate.id ~= ARGV[7] then return view('status') end
  local outcome = ARGV[8]
  if outcome == 'submitted' or (outcome == 'uncertain' and (not sms.active or sms.active.expiresAt <= now)) then
    sms.active = sms.candidate
  end
  sms.candidate = nil
  sms.delivery = outcome
  save()
  return view('status')
end

if action == 'verify' then
  if sms.attempts >= maxAttempts then return view('exhausted') end
  if not sms.active or sms.active.expiresAt <= now then return view('empty') end
  local difference = 0
  for i = 1, 64 do
    difference = bit.bor(difference, bit.bxor(string.byte(sms.active.digest, i), string.byte(ARGV[7], i)))
  end
  if difference ~= 0 then
    sms.attempts = sms.attempts + 1
    save()
    return view(sms.attempts >= maxAttempts and 'exhausted' or 'invalid')
  end
  -- Consume the parent sign-in challenge atomically across all verification methods.
  redis.call('DEL', KEYS[1])
  return view('verified')
end

return view('status')
`;

async function run(key: string, action: "status" | "reserve" | "finish" | "verify", ...args: string[]) {
  let result: OperationResult;
  try {
    result = await sendBoundedRedisCommand<OperationResult>([
      "EVAL", transition, "1", key, action, String(validityMs), String(cooldownMs),
      String(minimumSendWindowMs), String(sendLimit), String(attemptLimit), ...args,
    ], 1000);
  } catch {
    throw new ApiError("SMS verification is temporarily unavailable.", 503, undefined, { code: "SIGN_IN_SMS_UNAVAILABLE" });
  }
  const [state, delivery, resendAfterSeconds, canVerify, canResend] = result;
  if (state === "expired") {
    throw new ApiError("This verification session expired. Sign in again to continue.", 401, undefined, {
      code: "SIGN_IN_TOTP_SESSION_REQUIRED",
    });
  }
  if (state === "exhausted") {
    throw new ApiError("Too many incorrect SMS codes. Sign in again or use another method.", 429, undefined, {
      code: "SIGN_IN_SMS_ATTEMPTS_EXHAUSTED",
    });
  }
  return { state, status: { delivery, resendAfterSeconds, canVerify: canVerify === 1, canResend: canResend === 1 } };
}

export const readSmsChallenge = (key: string) => run(key, "status");
export const reserveSmsCode = (key: string, digest: string, resend: boolean, id: string) =>
  run(key, "reserve", digest, String(resend), id);
export const finishSmsSubmission = (key: string, id: string, outcome: SmsSubmission) => run(key, "finish", id, outcome);
export const verifySmsCode = (key: string, digest: string) => run(key, "verify", digest);
