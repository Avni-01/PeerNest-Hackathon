-- ============================================================
-- PeerNest — College Email OTP Verification
-- Migration 001
-- ============================================================
-- Additive only. Creates two NEW lowercase tables.
-- Does NOT alter, rename or drop any existing table or column.
-- Does NOT touch student, college, studentsubjects, studentprofile,
-- preferences, availability or college_registration_patterns.
--
-- Casing contract (Railway MySQL is Linux / case-sensitive):
--   * table identifiers  -> lowercase
--   * column identifiers -> original PascalCase, unchanged
--
-- Type contract (must match the referenced tables exactly):
--   college.CollegeID            -> varchar(20) NOT NULL
--   student.Email                -> varchar(150)
--   student.RegistrationNumber   -> varchar(30)
--   engine/charset               -> InnoDB / utf8mb4 / utf8mb4_general_ci
--
-- Run with:
--   mysql -h <host> -P <port> -u <user> -p <database> < 001_college_email_otp.sql
-- ============================================================


-- ------------------------------------------------------------
-- 1. college_email_domains
--    Maps an approved institutional email domain to a CollegeID.
--    One row per (CollegeID, Domain). Domain is unique across the
--    whole table so an address can never verify against two colleges.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `college_email_domains` (
  `DomainID`  int(11)      NOT NULL AUTO_INCREMENT,
  `CollegeID` varchar(20)  NOT NULL,
  `Domain`    varchar(255) NOT NULL,
  `CreatedAt` datetime     DEFAULT current_timestamp(),
  PRIMARY KEY (`DomainID`),
  UNIQUE KEY `uq_college_email_domains_domain` (`Domain`),
  KEY `fk_college_email_domains_college` (`CollegeID`),
  CONSTRAINT `fk_college_email_domains_college`
    FOREIGN KEY (`CollegeID`) REFERENCES `college` (`CollegeID`)
    ON UPDATE CASCADE
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- ------------------------------------------------------------
-- 2. email_verifications
--    Temporary OTP state. One active row per registration attempt.
--    Payload holds the bcrypt-hashed pending registration as JSON,
--    so no student row exists until the OTP is verified.
--    OtpHash is a bcrypt hash — the plain OTP is never stored.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `email_verifications` (
  `VerificationID`     int(11)      NOT NULL AUTO_INCREMENT,
  `Email`              varchar(150) NOT NULL,
  `CollegeID`          varchar(20)  NOT NULL,
  `RegistrationNumber` varchar(30)  NOT NULL,
  `Payload`            longtext     NOT NULL,
  `OtpHash`            varchar(255) NOT NULL,
  `Attempts`           int(11)      NOT NULL DEFAULT 0,
  `ExpiresAt`          datetime     NOT NULL,
  `LastSentAt`         datetime     NOT NULL,
  `ConsumedAt`         datetime     DEFAULT NULL,
  `CreatedAt`          datetime     DEFAULT current_timestamp(),
  PRIMARY KEY (`VerificationID`),
  KEY `idx_email_verifications_email_created` (`Email`, `CreatedAt`),
  KEY `fk_email_verifications_college` (`CollegeID`),
  CONSTRAINT `fk_email_verifications_college`
    FOREIGN KEY (`CollegeID`) REFERENCES `college` (`CollegeID`)
    ON UPDATE CASCADE
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- ------------------------------------------------------------
-- 3. Seed approved domains for the colleges that already exist.
--    INSERT IGNORE is idempotent and never overwrites a row you
--    have edited. EDIT THESE to match your real institutions.
-- ------------------------------------------------------------

INSERT IGNORE INTO `college_email_domains` (`CollegeID`, `Domain`) VALUES
  ('VITV', 'vitstudent.ac.in'),
  ('IITB', 'iitb.ac.in'),
  ('SRM',  'srmist.edu.in');


-- ------------------------------------------------------------
-- 4. Verification queries (read-only, run after migrating)
-- ------------------------------------------------------------

-- SELECT * FROM college_email_domains ORDER BY CollegeID, Domain;
-- SHOW CREATE TABLE email_verifications;
-- SELECT StudentID, Name, Email, CollegeID FROM student ORDER BY StudentID DESC LIMIT 5;


-- ------------------------------------------------------------
-- NOTE on duplicate registration numbers
-- ------------------------------------------------------------
-- The current `student` table has UNIQUE only on `Email`. There is
-- no unique index on `RegistrationNumber`, so duplicate registration
-- numbers are prevented in application code (auth.js) instead of by
-- the database. Do NOT add a unique index blindly — if existing rows
-- already contain duplicates the ALTER will fail. Check first:
--
--   SELECT RegistrationNumber, COUNT(*) c
--   FROM student
--   GROUP BY RegistrationNumber
--   HAVING c > 1;
--
-- Only if that returns zero rows, optionally:
--
--   ALTER TABLE `student`
--     ADD UNIQUE KEY `uq_student_registrationnumber` (`RegistrationNumber`);
