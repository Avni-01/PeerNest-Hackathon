import { useCallback, useEffect, useState } from "react";
import api from "../api";

const OTP_LENGTH = 6;
const DEFAULT_RESEND_SECONDS = 60;

function VerifyEmail({ email, onVerified, onChangeEmail }) {
  const [otp, setOtp] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_RESEND_SECONDS);

  // Resend cooldown countdown.
  useEffect(() => {
    if (secondsLeft <= 0) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const handleOtpChange = (event) => {
    // Digits only, never longer than the code.
    const digits = event.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH);

    setOtp(digits);
    setErrorMessage("");
  };

  const handleVerify = async (event) => {
    event.preventDefault();

    setErrorMessage("");
    setSuccessMessage("");

    if (otp.length !== OTP_LENGTH) {
      setErrorMessage(`Please enter the ${OTP_LENGTH}-digit code.`);
      return;
    }

    try {
      setVerifying(true);

      const response = await api.post("/auth/register/verify", {
        email,
        otp,
      });

      setSuccessMessage(
        response.data?.message ||
          "Email verified. Your account is ready — please log in."
      );

      // Follow the existing auth flow: success returns to Login.
      window.setTimeout(() => {
        if (onVerified) {
          onVerified();
        }
      }, 900);
    } catch (error) {
      const data = error.response?.data;

      setErrorMessage(
        data?.message || "Could not verify the code. Please try again."
      );

      if (typeof data?.retryAfterSeconds === "number") {
        setSecondsLeft(Math.max(0, data.retryAfterSeconds));
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = useCallback(async () => {
    if (secondsLeft > 0 || resending) {
      return;
    }

    setErrorMessage("");
    setSuccessMessage("");

    try {
      setResending(true);

      const response = await api.post("/auth/register/resend-otp", {
        email,
      });

      setOtp("");

      setSuccessMessage(
        response.data?.message || "A new verification code was sent."
      );

      setSecondsLeft(
        Number(response.data?.resendAfterSeconds) || DEFAULT_RESEND_SECONDS
      );
    } catch (error) {
      const data = error.response?.data;

      setErrorMessage(
        data?.message || "Could not resend the code. Please try again."
      );

      if (typeof data?.retryAfterSeconds === "number") {
        setSecondsLeft(Math.max(0, data.retryAfterSeconds));
      }
    } finally {
      setResending(false);
    }
  }, [email, resending, secondsLeft]);

  // Defensive: reached without an email to verify.
  if (!email) {
    return (
      <div className="page-container otp-container">
        <div className="card otp-card">
          <h1 className="page-title otp-title">Verify Your College Email</h1>

          <div className="error-message" role="alert">
            No email address to verify. Please sign up again.
          </div>

          <button
            type="button"
            className="btn otp-submit"
            onClick={onChangeEmail}
          >
            Back to sign up
          </button>
        </div>
      </div>
    );
  }

  const busy = verifying || resending;

  return (
    <div className="page-container otp-container">
      <div className="card otp-card">
        <span className="otp-eyebrow">PeerNest</span>

        <h1 className="page-title otp-title">Verify Your College Email</h1>

        <p className="page-subtitle otp-subtitle">
          Enter the {OTP_LENGTH}-digit code we sent to confirm you own this
          college email address.
        </p>

        <div className="otp-email" title={email}>
          <span className="otp-email-label">Code sent to</span>
          <strong className="otp-email-value">{email}</strong>
        </div>

        {errorMessage && (
          <div className="error-message" role="alert">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="success-message" role="status">
            {successMessage}
          </div>
        )}

        <form onSubmit={handleVerify}>
          <div className="form-group">
            <label htmlFor="otp-code">Verification Code</label>

            <input
              id="otp-code"
              name="otp"
              className="otp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={OTP_LENGTH}
              placeholder="000000"
              value={otp}
              onChange={handleOtpChange}
              disabled={busy}
              aria-describedby="otp-hint"
              autoFocus
              required
            />

            <small id="otp-hint" className="otp-hint">
              The code expires 10 minutes after it is sent.
            </small>
          </div>

          <button
            type="submit"
            className="btn otp-submit"
            disabled={busy || otp.length !== OTP_LENGTH}
          >
            {verifying ? "Verifying..." : "Verify Email"}
          </button>
        </form>

        <div className="otp-actions">
          <button
            type="button"
            className="otp-link"
            onClick={handleResend}
            disabled={busy || secondsLeft > 0}
          >
            {resending
              ? "Sending a new code..."
              : secondsLeft > 0
                ? `Resend code in ${secondsLeft}s`
                : "Resend code"}
          </button>

          <span className="otp-divider" aria-hidden="true">
            ·
          </span>

          <button
            type="button"
            className="otp-link"
            onClick={onChangeEmail}
            disabled={busy}
          >
            Change email
          </button>
        </div>
      </div>
    </div>
  );
}

export default VerifyEmail;
