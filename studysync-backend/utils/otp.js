const crypto = require("crypto");
const bcrypt = require("bcrypt");

// =====================================
// POLICY CONSTANTS
// =====================================

const OTP_LENGTH = 6;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const BCRYPT_ROUNDS = 10;

// =====================================
// OTP GENERATION
// =====================================

/**
 * Cryptographically secure 6-digit OTP, zero-padded.
 * crypto.randomInt is uniform over [0, 1000000) — no modulo bias.
 */
function generateOtp() {
  const value = crypto.randomInt(0, 10 ** OTP_LENGTH);
  return String(value).padStart(OTP_LENGTH, "0");
}

/**
 * Store only a bcrypt hash. The plain OTP never touches the database.
 */
async function hashOtp(otp) {
  return bcrypt.hash(otp, BCRYPT_ROUNDS);
}

/**
 * Constant-time comparison is handled by bcrypt.compare.
 */
async function verifyOtpHash(otp, hash) {
  if (typeof otp !== "string" || typeof hash !== "string") {
    return false;
  }

  if (!/^\d{6}$/.test(otp)) {
    return false;
  }

  try {
    return await bcrypt.compare(otp, hash);
  } catch (error) {
    // Malformed hash in the row — treat as a failed verification,
    // never as a success, and never echo the hash.
    console.error("OTP hash comparison failed");
    return false;
  }
}

// =====================================
// IN-MEMORY RATE LIMITER
// =====================================
// Deliberately dependency-free. Scope: a single Node process.
// On Render with more than one instance each instance keeps its own
// counters, so this is a brute-force speed bump, not a hard quota.
// The per-row Attempts counter in email_verifications is the
// authoritative limit on guesses for a single OTP.

const buckets = new Map();

function prune(bucket, now, windowMs) {
  const cutoff = now - windowMs;
  let index = 0;

  while (index < bucket.length && bucket[index] <= cutoff) {
    index++;
  }

  if (index > 0) {
    bucket.splice(0, index);
  }

  return bucket;
}

/**
 * @returns {{ allowed: boolean, retryAfterSeconds: number }}
 */
function consumeRateLimit(key, max, windowMs) {
  const now = Date.now();
  const bucket = prune(buckets.get(key) || [], now, windowMs);

  if (bucket.length >= max) {
    buckets.set(key, bucket);

    const oldest = bucket[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - now) / 1000)
    );

    return { allowed: false, retryAfterSeconds };
  }

  bucket.push(now);
  buckets.set(key, bucket);

  return { allowed: true, retryAfterSeconds: 0 };
}

// Keep the map from growing without bound on a long-lived process.
const sweep = setInterval(() => {
  const now = Date.now();
  const maxWindow = 60 * 60 * 1000;

  for (const [key, bucket] of buckets) {
    if (prune(bucket, now, maxWindow).length === 0) {
      buckets.delete(key);
    }
  }
}, 10 * 60 * 1000);

if (typeof sweep.unref === "function") {
  sweep.unref();
}

// =====================================
// LIMIT PROFILES
// =====================================

const LIMITS = {
  // Sending an OTP costs an email — keep this tight.
  sendPerEmail: { max: 5, windowMs: 15 * 60 * 1000 },
  sendPerIp: { max: 10, windowMs: 15 * 60 * 1000 },

  // Verification guesses.
  verifyPerEmail: { max: 10, windowMs: 15 * 60 * 1000 },
  verifyPerIp: { max: 20, windowMs: 15 * 60 * 1000 },
};

/**
 * Normalise an email for use as a rate-limit key.
 */
function emailKey(email) {
  return `email:${String(email || "").trim().toLowerCase()}`;
}

/**
 * Normalise an IP for use as a rate-limit key. Render terminates TLS,
 * so the client address arrives in x-forwarded-for.
 */
function ipKey(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : String(forwarded || "").split(",")[0];

  const ip = raw.trim() || req.ip || req.socket?.remoteAddress || "unknown";

  return `ip:${ip}`;
}

module.exports = {
  OTP_LENGTH,
  OTP_TTL_MS,
  MAX_ATTEMPTS,
  RESEND_COOLDOWN_MS,
  LIMITS,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  consumeRateLimit,
  emailKey,
  ipKey,
};
