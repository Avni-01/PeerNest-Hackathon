import { useCallback, useEffect, useState } from "react";
import axios from "axios";

const API_BASE = "https://peernest-hackathon-1.onrender.com/api";

function Register({ onOtpSent, onLogin }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    registrationNumber: "",
    branch: "",
    semester: "",
    collegeID: "",
  });

  const [colleges, setColleges] = useState([]);
  const [collegesLoading, setCollegesLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Load the existing college records for the dropdown.
  const loadColleges = useCallback(async () => {
    setCollegesLoading(true);

    try {
      const response = await axios.get(`${API_BASE}/auth/colleges`);

      setColleges(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error(
        "Load colleges error:",
        error.response?.data || error.message
      );

      setErrorMessage(
        error.response?.data?.message ||
          "Could not load the college list. Please refresh the page."
      );
    } finally {
      setCollegesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadColleges();
  }, [loadColleges]);


  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setErrorMessage("");
    setSuccessMessage("");
  };

  const handleRegister = async (e) => {
    e.preventDefault();

    setErrorMessage("");
    setSuccessMessage("");

    if (
      !formData.name.trim() ||
      !formData.email.trim() ||
      !formData.password ||
      !formData.registrationNumber.trim()
    ) {
      setErrorMessage("Please fill in all required fields.");
      return;
    }

    if (formData.password.length < 6) {
      setErrorMessage("Password must contain at least 6 characters.");
      return;
    }

    if (
      formData.semester &&
      (!Number.isInteger(Number(formData.semester)) ||
        Number(formData.semester) < 1)
    ) {
      setErrorMessage("Semester must be a positive whole number.");
      return;
    }

    if (!formData.collegeID) {
      setErrorMessage("Please select your college.");
      return;
    }

    const registrationNumber = formData.registrationNumber
      .trim()
      .toUpperCase();

    try {
      setLoading(true);

      const response = await axios.post(`${API_BASE}/auth/register`, {
        collegeID: formData.collegeID,
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        registrationNumber: registrationNumber,
        branch: formData.branch.trim() || null,
        semester: formData.semester
          ? Number(formData.semester)
          : null,
      });

      setSuccessMessage(
        response.data.message ||
          "Verification code sent to your college email."
      );

      const pendingEmail =
        response.data.email || formData.email.trim().toLowerCase();

      setFormData({
        name: "",
        email: "",
        password: "",
        registrationNumber: "",
        branch: "",
        semester: "",
        collegeID: "",
      });

      // Hand off to the verification screen. No account exists yet.
      if (onOtpSent) {
        onOtpSent({
          email: pendingEmail,
          collegeID: response.data.collegeID || null,
        });
      } else if (onLogin) {
        onLogin();
      }

    } catch (error) {
      console.error(
        "Registration error:",
        error.response?.data || error
      );

      setErrorMessage(
        error.response?.data?.message ||
          "Registration failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (

    <div
      className="page-container"
      style={{
        maxWidth: "550px",
        minHeight: "80vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div className="card" style={{ width: "100%" }}>
        <h1 className="page-title" style={{ fontSize: "32px" }}>
          Create Your PeerNest Account
        </h1>

        <p className="page-subtitle">
          Join PeerNest and find people to study with.
        </p>

        {errorMessage && (
          <div className="error-message">{errorMessage}</div>
        )}

        {successMessage && (
          <div className="success-message">{successMessage}</div>
        )}

        <form onSubmit={handleRegister}>
          <div className="form-group">
            <label htmlFor="register-name">Full Name *</label>
            <input
              id="register-name"
              name="name"
              type="text"
              placeholder="Enter your full name"
              value={formData.name}
              onChange={handleChange}
              autoComplete="name"
              disabled={loading}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-college">College *</label>
            <select
              id="register-college"
              name="collegeID"
              value={formData.collegeID}
              onChange={handleChange}
              disabled={loading || collegesLoading}
              required
            >
              <option value="">
                {collegesLoading
                  ? "Loading colleges..."
                  : "Select your college"}
              </option>

              {colleges.map((college) => (
                <option
                  key={college.CollegeID}
                  value={college.CollegeID}
                >
                  {college.CollegeName}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="register-email">
              College Email Address *
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              placeholder="you@yourcollege.edu"
              value={formData.email}
              onChange={handleChange}
              autoComplete="email"
              disabled={loading}
              required
            />
            <small>
              We send a 6-digit code to this address to confirm you
              belong to the college you selected.
            </small>
          </div>


          <div className="form-group">
            <label htmlFor="register-password">Password *</label>
            <input
              id="register-password"
              name="password"
              type="password"
              placeholder="Create a password (minimum 6 characters)"
              value={formData.password}
              onChange={handleChange}
              autoComplete="new-password"
              minLength={6}
              disabled={loading}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-number">
              College Registration Number *
            </label>
            <input
              id="register-number"
              name="registrationNumber"
              type="text"
              placeholder="Enter your actual college registration number"
              value={formData.registrationNumber}
              onChange={handleChange}
              autoComplete="off"
              disabled={loading}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-branch">Branch</label>
            <input
              id="register-branch"
              name="branch"
              type="text"
              placeholder="Example: CSE"
              value={formData.branch}
              onChange={handleChange}
              disabled={loading}
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-semester">Semester</label>
            <input
              id="register-semester"
              name="semester"
              type="number"
              placeholder="Enter your semester"
              value={formData.semester}
              onChange={handleChange}
              min="1"
              disabled={loading}
            />
          </div>

          <button
            type="submit"
            className="btn"
            style={{ width: "100%" }}
            disabled={loading}
          >
            {loading ? "Sending Code..." : "Send Verification Code"}

          </button>
        </form>

        <p style={{ textAlign: "center", marginTop: "24px" }}>
          Already have an account?{" "}
          <button
            type="button"
            className="btn-secondary"
            onClick={onLogin}
            disabled={loading}
          >
            Login
          </button>
        </p>
      </div>
    </div>
  );
}

export default Register;