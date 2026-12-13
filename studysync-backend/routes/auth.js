
const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("../db");

const otp = require("../utils/otp");
const mailer = require("../utils/mailer");

const router = express.Router();

// =====================================
// HELPERS
// =====================================

function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, results) => {
      if (err) {
        reject(err);
        return;
      }

      resolve(results);
    });
  });
}

function normaliseEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normaliseRegistrationNumber(value) {
  return String(value || "").trim().toUpperCase();
}

function emailDomain(email) {
  const parts = String(email || "").split("@");
  return parts.length === 2 ? parts[1].toLowerCase() : "";
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ""));
}

function isMissingSchemaError(error) {
  return (
    error &&
    (error.code === "ER_NO_SUCH_TABLE" ||
      error.code === "ER_BAD_FIELD_ERROR")
  );
}

async function loadCollegeDomains(collegeID) {
  try {
    return await query(
      "SELECT Domain FROM college_email_domains WHERE CollegeID = ?",
      [collegeID]
    );
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }

    throw error;
  }
}

async function findStudentByEmail(email) {
  const rows = await query(
    "SELECT StudentID FROM student WHERE Email = ? LIMIT 1",
    [email]
  );

  return rows.length > 0 ? rows[0] : null;
}

async function findStudentByRegistrationNumber(registrationNumber) {
  const rows = await query(
    "SELECT StudentID FROM student WHERE RegistrationNumber = ? LIMIT 1",
    [registrationNumber]
  );

  return rows.length > 0 ? rows[0] : null;
}

// =====================================
// GET COLLEGES
// GET /api/auth/colleges
// =====================================

router.get("/colleges", async (req, res) => {
  try {
    const colleges = await query(
      "SELECT CollegeID, CollegeName FROM college ORDER BY CollegeName"
    );

    return res.json(colleges);
  } catch (error) {
    console.error("College list error:", error.message);

    return res.status(500).json({
      message: "Could not load colleges.",
    });
  }
});

// =====================================
// REGISTER — STEP 1: REQUEST OTP
// POST /api/auth/register
// =====================================

router.post("/register", async (req, res) => {
  const {
    name,
    email,
    password,
    registrationNumber,
    branch,
    semester,
    collegeID: requestedCollegeID,
  } = req.body || {};

  // Required fields
  if (
    !name?.trim() ||
    !email?.trim() ||
    !password ||
    !registrationNumber?.trim()
  ) {
    return res.status(400).json({
      message:
        "Name, email, password, and college registration number are required.",
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      message: "Password must contain at least 6 characters.",
    });
  }

  if (
    semester !== undefined &&
    semester !== null &&
    semester !== "" &&
    (!Number.isInteger(Number(semester)) || Number(semester) < 1)
  ) {
    return res.status(400).json({
      message: "Semester must be a positive whole number.",
    });
  }

  const normalizedEmail = normaliseEmail(email);

  if (!isValidEmail(normalizedEmail)) {
    return res.status(400).json({
      message: "Please enter a valid email address.",
    });
  }

  const normalizedRegistrationNumber =
    normaliseRegistrationNumber(registrationNumber);

  // College must come from the user's dropdown selection.
  const collegeID = String(requestedCollegeID || "").trim();

  if (!collegeID) {
    return res.status(400).json({
      message: "Please select your college.",
    });
  }

  // Rate limiting
  const byEmail = otp.consumeRateLimit(
    otp.emailKey(normalizedEmail),
    otp.LIMITS.sendPerEmail.max,
    otp.LIMITS.sendPerEmail.windowMs
  );

  const byIp = otp.consumeRateLimit(
    otp.ipKey(req),
    otp.LIMITS.sendPerIp.max,
    otp.LIMITS.sendPerIp.windowMs
  );

  if (!byEmail.allowed || !byIp.allowed) {
    const retryAfterSeconds = Math.max(
      byEmail.retryAfterSeconds,
      byIp.retryAfterSeconds
    );

    res.set("Retry-After", String(retryAfterSeconds));

    return res.status(429).json({
      message: "Too many verification requests. Please wait before retrying.",
      retryAfterSeconds,
    });
  }

  try {
    // Check selected college exists
    const colleges = await query(
      "SELECT CollegeID, CollegeName FROM college WHERE CollegeID = ? LIMIT 1",
      [collegeID]
    );

    if (colleges.length === 0) {
      return res.status(400).json({
        message: "Please select a valid college.",
      });
    }

    const collegeName = colleges[0].CollegeName;

    // Check approved email domains
    const domainRows = await loadCollegeDomains(collegeID);

    if (domainRows === null) {
      return res.status(503).json({
        message:
          "College email verification is not configured yet. " +
          "The database migration has not been applied.",
      });
    }

    if (domainRows.length === 0) {
      return res.status(503).json({
        message:
          "No approved college email domains are configured for this college yet.",
      });
    }

    const approvedDomains = domainRows.map((row) =>
      String(row.Domain).toLowerCase()
    );

    const domain = emailDomain(normalizedEmail);

    if (!approvedDomains.includes(domain)) {
      return res.status(400).json({
        message:
          `Use your ${collegeName} email address. ` +
          `Approved domains: ${approvedDomains
            .map((d) => "@" + d)
            .join(", ")}.`,
      });
    }

    // Check duplicates
    if (await findStudentByEmail(normalizedEmail)) {
      return res.status(409).json({
        message: "Email already registered. Please log in instead.",
      });
    }

    if (
      await findStudentByRegistrationNumber(
        normalizedRegistrationNumber
      )
    ) {
      return res.status(409).json({
        message: "This registration number is already registered.",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    const payload = JSON.stringify({
      collegeID,
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      registrationNumber: normalizedRegistrationNumber,
      branch: branch?.trim() || null,
      semester:
        semester === undefined || semester === null || semester === ""
          ? null
          : Number(semester),
    });

    // Generate OTP
    const plainOtp = otp.generateOtp();
    const otpHash = await otp.hashOtp(plainOtp);

    // Invalidate previous active OTPs
    await query(
      "UPDATE email_verifications " +
        "SET ConsumedAt = UTC_TIMESTAMP() " +
        "WHERE Email = ? AND ConsumedAt IS NULL",
      [normalizedEmail]
    );

    // Save pending registration
    await query(
      "INSERT INTO email_verifications " +
        "(Email, CollegeID, RegistrationNumber, Payload, OtpHash, Attempts, " +
        "ExpiresAt, LastSentAt) " +
        "VALUES (?, ?, ?, ?, ?, 0, " +
        "DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND), UTC_TIMESTAMP())",
      [
        normalizedEmail,
        collegeID,
        normalizedRegistrationNumber,
        payload,
        otpHash,
        Math.floor(otp.OTP_TTL_MS / 1000),
      ]
    );

    // Send OTP email
    try {
      await mailer.sendOtpEmail({
        to: normalizedEmail,
        otp: plainOtp,
        collegeName,
        expiresInMinutes: Math.floor(otp.OTP_TTL_MS / 60000),
      });
    } catch (sendError) {
      await query(
        "UPDATE email_verifications " +
          "SET ConsumedAt = UTC_TIMESTAMP() " +
          "WHERE Email = ? AND ConsumedAt IS NULL",
        [normalizedEmail]
      );

      return res.status(502).json({
        message:
          sendError.message ||
          "Could not send the verification email. Please try again.",
      });
    }

    return res.status(200).json({
      message: `We sent a 6-digit verification code to ${normalizedEmail}.`,
      email: normalizedEmail,
      collegeID,
      expiresInSeconds: Math.floor(otp.OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.floor(otp.RESEND_COOLDOWN_MS / 1000),
    });
  } catch (error) {
    console.error("Registration request error:", error.message);

    return res.status(500).json({
      message: "Server error during registration.",
    });
  }
});

// =====================================
// REGISTER — STEP 2: VERIFY OTP
// POST /api/auth/register/verify
// =====================================

router.post("/register/verify", async (req, res) => {
  const { email, otp: submittedOtp } = req.body || {};

  if (!email?.trim() || !submittedOtp) {
    return res.status(400).json({
      message: "Email and verification code are required.",
    });
  }

  const normalizedEmail = normaliseEmail(email);

  if (!/^\d{6}$/.test(String(submittedOtp).trim())) {
    return res.status(400).json({
      message: "The verification code must be 6 digits.",
    });
  }

  const byEmail = otp.consumeRateLimit(
    otp.emailKey(normalizedEmail),
    otp.LIMITS.verifyPerEmail.max,
    otp.LIMITS.verifyPerEmail.windowMs
  );

  const byIp = otp.consumeRateLimit(
    otp.ipKey(req),
    otp.LIMITS.verifyPerIp.max,
    otp.LIMITS.verifyPerIp.windowMs
  );

  if (!byEmail.allowed || !byIp.allowed) {
    const retryAfterSeconds = Math.max(
      byEmail.retryAfterSeconds,
      byIp.retryAfterSeconds
    );

    res.set("Retry-After", String(retryAfterSeconds));

    return res.status(429).json({
      message: "Too many verification attempts. Please wait before retrying.",
      retryAfterSeconds,
    });
  }

  try {
    const rows = await query(
      "SELECT VerificationID, CollegeID, Payload, OtpHash, Attempts, " +
        "TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), ExpiresAt) AS SecondsLeft " +
        "FROM email_verifications " +
        "WHERE Email = ? AND ConsumedAt IS NULL " +
        "ORDER BY VerificationID DESC LIMIT 1",
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(400).json({
        message:
          "No active verification found for this email. Please request a new code.",
      });
    }

    const record = rows[0];

    if (Number(record.Attempts) >= otp.MAX_ATTEMPTS) {
      return res.status(429).json({
        message:
          "Too many incorrect attempts. Please request a new verification code.",
      });
    }

    if (Number(record.SecondsLeft) <= 0) {
      return res.status(400).json({
        message:
          "This verification code has expired. Please request a new one.",
      });
    }

    const isCorrect = await otp.verifyOtpHash(
      String(submittedOtp).trim(),
      record.OtpHash
    );

    if (!isCorrect) {
      await query(
        "UPDATE email_verifications SET Attempts = Attempts + 1 " +
          "WHERE VerificationID = ?",
        [record.VerificationID]
      );

      const attemptsUsed = Number(record.Attempts) + 1;
      const attemptsLeft = Math.max(
        0,
        otp.MAX_ATTEMPTS - attemptsUsed
      );

      if (attemptsLeft === 0) {
        return res.status(429).json({
          message:
            "Too many incorrect attempts. Please request a new verification code.",
        });
      }

      return res.status(400).json({
        message: `Incorrect verification code. ${attemptsLeft} attempt${
          attemptsLeft === 1 ? "" : "s"
        } remaining.`,
        attemptsLeft,
      });
    }

    // Correct OTP: prepare student record
    let pending;

    try {
      pending = JSON.parse(record.Payload);
    } catch (parseError) {
      console.error("Corrupt verification payload");

      return res.status(500).json({
        message: "Could not complete registration. Please start again.",
      });
    }

    // Re-check duplicates
    if (await findStudentByEmail(pending.email)) {
      return res.status(409).json({
        message: "Email already registered. Please log in instead.",
      });
    }

    if (
      await findStudentByRegistrationNumber(
        pending.registrationNumber
      )
    ) {
      return res.status(409).json({
        message: "This registration number is already registered.",
      });
    }

    const insertSQL = `
      INSERT INTO student
      (
        CollegeID,
        Name,
        Email,
        Password,
        Branch,
        Semester,
        RegistrationNumber
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    const values = [
      pending.collegeID,
      pending.name,
      pending.email,
      pending.password,
      pending.branch,
      pending.semester,
      pending.registrationNumber,
    ];

    let result;

    try {
      result = await query(insertSQL, values);
    } catch (insertError) {
      console.error("Register student error:", insertError.message);

      if (insertError.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
          message:
            "This email or registration number is already registered.",
        });
      }

      if (
        insertError.code === "ER_NO_REFERENCED_ROW_2" ||
        insertError.code === "ER_NO_REFERENCED_ROW"
      ) {
        return res.status(400).json({
          message: "The selected college does not exist in the database.",
        });
      }

      return res.status(500).json({
        message: "Could not register student.",
      });
    }

    await query(
      "UPDATE email_verifications SET ConsumedAt = UTC_TIMESTAMP() " +
        "WHERE VerificationID = ?",
      [record.VerificationID]
    );

    return res.status(201).json({
      message:
        `Student registered successfully under ${pending.collegeID}. ` +
        "Please log in.",
      studentID: result.insertId,
      collegeID: pending.collegeID,
    });
  } catch (error) {
    console.error("Registration verification error:", error.message);

    return res.status(500).json({
      message: "Server error during registration.",
    });
  }
});

// =====================================
// RESEND OTP
// POST /api/auth/register/resend-otp
// =====================================

router.post("/register/resend-otp", async (req, res) => {
  const { email } = req.body || {};

  if (!email?.trim()) {
    return res.status(400).json({
      message: "Email is required.",
    });
  }

  const normalizedEmail = normaliseEmail(email);

  const byEmail = otp.consumeRateLimit(
    otp.emailKey(normalizedEmail),
    otp.LIMITS.sendPerEmail.max,
    otp.LIMITS.sendPerEmail.windowMs
  );

  const byIp = otp.consumeRateLimit(
    otp.ipKey(req),
    otp.LIMITS.sendPerIp.max,
    otp.LIMITS.sendPerIp.windowMs
  );

  if (!byEmail.allowed || !byIp.allowed) {
    const retryAfterSeconds = Math.max(
      byEmail.retryAfterSeconds,
      byIp.retryAfterSeconds
    );

    res.set("Retry-After", String(retryAfterSeconds));

    return res.status(429).json({
      message: "Too many verification requests. Please wait before retrying.",
      retryAfterSeconds,
    });
  }

  try {
    const rows = await query(
      "SELECT VerificationID, CollegeID, Payload, " +
        "TIMESTAMPDIFF(SECOND, LastSentAt, UTC_TIMESTAMP()) AS SecondsSinceSent " +
        "FROM email_verifications " +
        "WHERE Email = ? AND ConsumedAt IS NULL " +
        "ORDER BY VerificationID DESC LIMIT 1",
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(400).json({
        message:
          "No pending registration found for this email. Please sign up again.",
      });
    }

    const record = rows[0];
    const cooldownSeconds = Math.floor(
      otp.RESEND_COOLDOWN_MS / 1000
    );
    const secondsSinceSent = Number(record.SecondsSinceSent) || 0;

    if (secondsSinceSent < cooldownSeconds) {
      const retryAfterSeconds = Math.max(
        1,
        cooldownSeconds - secondsSinceSent
      );

      res.set("Retry-After", String(retryAfterSeconds));

      return res.status(429).json({
        message: `Please wait ${retryAfterSeconds}s before requesting another code.`,
        retryAfterSeconds,
      });
    }

    let collegeName = "";

    try {
      const parsed = JSON.parse(record.Payload);
      const colleges = await query(
        "SELECT CollegeName FROM college WHERE CollegeID = ? LIMIT 1",
        [parsed.collegeID]
      );

      collegeName = colleges.length > 0 ? colleges[0].CollegeName : "";
    } catch (lookupError) {
      console.error("Resend college lookup failed:", lookupError.message);
    }

    const plainOtp = otp.generateOtp();
    const otpHash = await otp.hashOtp(plainOtp);

    // Send first so a mail failure does not invalidate the previous OTP.
    try {
      await mailer.sendOtpEmail({
        to: normalizedEmail,
        otp: plainOtp,
        collegeName,
        expiresInMinutes: Math.floor(otp.OTP_TTL_MS / 60000),
      });
    } catch (sendError) {
      return res.status(502).json({
        message:
          sendError.message ||
          "Could not send the verification email. Please try again.",
      });
    }

    await query(
      "UPDATE email_verifications SET " +
        "OtpHash = ?, Attempts = 0, " +
        "ExpiresAt = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND), " +
        "LastSentAt = UTC_TIMESTAMP() " +
        "WHERE VerificationID = ?",
      [
        otpHash,
        Math.floor(otp.OTP_TTL_MS / 1000),
        record.VerificationID,
      ]
    );

    return res.status(200).json({
      message: `A new verification code was sent to ${normalizedEmail}.`,
      email: normalizedEmail,
      expiresInSeconds: Math.floor(otp.OTP_TTL_MS / 1000),
      resendAfterSeconds: cooldownSeconds,
    });
  } catch (error) {
    console.error("Resend OTP error:", error.message);

    return res.status(500).json({
      message: "Server error while resending the verification code.",
    });
  }
});

// =====================================
// LOGIN
// POST /api/auth/login
// =====================================

router.post("/login", (req, res) => {
  const { email, password } = req.body;

  if (!email?.trim() || !password) {
    return res.status(400).json({
      message: "Please provide email and password.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  const sql = `
    SELECT StudentID, Name, Email, Password, CollegeID
    FROM student
    WHERE Email = ?
  `;

  db.query(sql, [normalizedEmail], async (err, results) => {
    if (err) {
      console.error("Login database error:", err);

      return res.status(500).json({
        message: "Database error during login.",
      });
    }

    if (results.length === 0) {
      return res.status(404).json({
        message: "Email is not registered. Please sign up.",
      });
    }

    const student = results[0];

    try {
      const passwordMatch = await bcrypt.compare(
        password,
        student.Password
      );

      if (!passwordMatch) {
        return res.status(401).json({
          message: "Incorrect password. Please try again.",
        });
      }

      if (!process.env.JWT_SECRET) {
        console.error("JWT_SECRET is missing.");

        return res.status(500).json({
          message: "Server authentication is not configured.",
        });
      }

      const token = jwt.sign(
        {
          studentID: student.StudentID,
          email: student.Email,
        },
        process.env.JWT_SECRET,
        { expiresIn: "1d" }
      );

      return res.json({
        message: "Login successful",
        token,
        studentID: student.StudentID,
        name: student.Name,
        collegeID: student.CollegeID,
      });
    } catch (loginError) {
      console.error("Login error:", loginError);

      return res.status(500).json({
        message: "Server error during login.",
      });
    }
  });
});

module.exports = router;
