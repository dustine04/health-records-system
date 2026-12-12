import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Lock,
  Mail,
  UserRound,
  ShieldCheck,
} from "lucide-react";
import { supabase } from "../lib/supabase";

const ForgotPassword = () => {
  const navigate = useNavigate();

  const [step, setStep] = useState(1);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const request = async (body) => {
    const { data, error } = await supabase.functions.invoke(
      "mchms-password-reset",
      { body },
    );
    if (error)
      throw new Error(
        "Password reset service unavailable. Please try again later.",
      );
    return data?.ok === true;
  };
  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanUsername = username.trim();
      if (!cleanUsername) throw new Error("Enter your username.");
      if (
        !(await request({
          action: "send",
          username: cleanUsername,
          email: cleanEmail,
        }))
      )
        throw new Error("Unable to request a code.");
      setEmail(cleanEmail);
      setUsername(cleanUsername);
      setOtp("");
      setStep(2);
      setMessage(
        "If an eligible account exists, a verification code will be sent. Check your inbox and spam folder.",
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setMessage("");
    setLoading(true);
    try {
      if (!(await request({ action: "verify", username, email, otp })))
        throw new Error(
          "Invalid or expired code. Request a new code if needed.",
        );
      setStep(3);
      setMessage("Verification successful.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };
  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setMessage("");
    if (
      newPassword.length < 12 ||
      newPassword.length > 128 ||
      newPassword !== confirmPassword
    ) {
      setError("Use 12–128 characters and matching passwords.");
      return;
    }
    setLoading(true);
    try {
      if (
        !(await request({
          action: "reset",
          username,
          email,
          otp,
          password: newPassword,
        }))
      )
        throw new Error("Reset rejected. Request a new verification code.");
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setStep(4);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const goBack = () => {
    if (step === 1) {
      navigate("/");
    } else if (step === 2) {
      setStep(1);
      setOtp("");
      setError("");
      setMessage("");
    } else if (step === 3) {
      setStep(2);
      setError("");
      setMessage("");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* =====================================================
          LEFT SIDE
      ===================================================== */}

      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-700">
        <div className="absolute inset-0 bg-black/10" />

        <div className="relative z-10 flex flex-col justify-center px-16 text-white">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-12 h-12 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center">
              <HeartPulse size={28} />
            </div>

            <div>
              <h1 className="text-xl font-bold">City Health Office</h1>

              <p className="text-sm text-white/70">
                Health Records Management System
              </p>
            </div>
          </div>

          <h2 className="text-4xl font-bold leading-tight max-w-lg">
            Securely recover your account.
          </h2>

          <p className="mt-5 text-white/80 max-w-md leading-relaxed">
            We will verify your registered email address before allowing you to
            create a new password.
          </p>

          <div className="mt-10 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                <Mail size={18} />
              </div>

              <span className="text-sm text-white/90">
                Verification through your registered email
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                <ShieldCheck size={18} />
              </div>

              <span className="text-sm text-white/90">
                Secure one-time verification code
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                <Lock size={18} />
              </div>

              <span className="text-sm text-white/90">
                Create a new password
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================
          RIGHT SIDE
      ===================================================== */}

      <div className="w-full lg:w-1/2 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-md">
          {/* Mobile Logo */}

          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <HeartPulse size={24} />
            </div>

            <div>
              <h1 className="font-bold text-slate-800">City Health Office</h1>

              <p className="text-xs text-slate-500">
                Health Records Management System
              </p>
            </div>
          </div>

          {/* Back */}

          <button
            type="button"
            onClick={goBack}
            disabled={loading}
            className="flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-600 transition mb-8"
          >
            <ArrowLeft size={17} />

            {step === 1 ? "Back to Login" : "Back"}
          </button>

          {/* Header */}

          <div className="mb-8">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mb-5">
              {step === 1 && <Mail size={27} />}
              {step === 2 && <ShieldCheck size={27} />}
              {step === 3 && <KeyRound size={27} />}
              {step === 4 && <CheckCircle2 size={27} />}
            </div>

            {step === 1 && (
              <>
                <h2 className="text-3xl font-bold text-slate-800">
                  Forgot Password?
                </h2>

                <p className="mt-2 text-slate-500">
                  Enter your username and registered email address and we'll
                  send you a verification code.
                </p>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="text-3xl font-bold text-slate-800">
                  Verify OTP
                </h2>

                <p className="mt-2 text-slate-500">
                  Enter the 6-digit verification code sent to:
                </p>

                <p className="mt-1 font-semibold text-emerald-600 break-all">
                  {email}
                  <span className="block text-slate-500">
                    Account: {username}
                  </span>
                </p>
              </>
            )}

            {step === 3 && (
              <>
                <h2 className="text-3xl font-bold text-slate-800">
                  Create New Password
                </h2>

                <p className="mt-2 text-slate-500">
                  Choose a new password for your account.
                </p>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="text-3xl font-bold text-slate-800">
                  Password Updated
                </h2>

                <p className="mt-2 text-slate-500">
                  Your password has been successfully changed.
                </p>
              </>
            )}
          </div>

          {/* ERROR */}

          {error && (
            <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {/* SUCCESS */}

          {message && (
            <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              {message}
            </div>
          )}

          {/* =================================================
              STEP 1
          ================================================= */}

          {step === 1 && (
            <form onSubmit={handleSendOtp} className="space-y-5">
              <div>
                <label
                  htmlFor="reset-username"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Username
                </label>
                <div className="relative">
                  <UserRound
                    size={19}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="reset-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    disabled={loading}
                    maxLength={254}
                    autoComplete="username"
                    placeholder="Enter your username"
                    className="w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 py-3.5 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Registered Email
                </label>

                <div className="relative">
                  <Mail
                    size={19}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type="email"
                    disabled={loading}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 py-3.5 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
                    autoComplete="email"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold py-3.5 transition"
              >
                {loading ? (
                  "Sending..."
                ) : (
                  <>
                    Send Verification Code
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          )}

          {/* =================================================
              STEP 2
          ================================================= */}

          {step === 2 && (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Verification Code
                </label>

                <div className="relative">
                  <ShieldCheck
                    size={19}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit OTP"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 py-3.5 text-center tracking-[0.4em] font-semibold text-lg outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold py-3.5 transition"
              >
                {loading ? (
                  "Verifying..."
                ) : (
                  <>
                    Verify Code
                    <ArrowRight size={18} />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setStep(1);
                  setOtp("");
                  setMessage("");
                  setError("");
                }}
                className="w-full text-sm text-emerald-600 hover:text-emerald-700 font-medium"
              >
                Request a new code or use a different account
              </button>
            </form>
          )}

          {/* =================================================
              STEP 3
          ================================================= */}

          {step === 3 && (
            <form onSubmit={handleResetPassword} className="space-y-5">
              {/* New Password */}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  New Password
                </label>

                <div className="relative">
                  <Lock
                    size={19}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white pl-11 pr-12 py-3.5 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
                    autoComplete="new-password"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
              </div>

              {/* Confirm Password */}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Confirm New Password
                </label>

                <div className="relative">
                  <Lock
                    size={19}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white pl-11 pr-12 py-3.5 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
                    autoComplete="new-password"
                  />

                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={19} />
                    ) : (
                      <Eye size={19} />
                    )}
                  </button>
                </div>
              </div>

              {/* Requirements */}

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-500">
                <p className="font-medium text-slate-700 mb-1">
                  Password requirements
                </p>

                <p>• 12–128 characters</p>
                <p>• Both passwords must match</p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold py-3.5 transition"
              >
                {loading ? (
                  "Updating..."
                ) : (
                  <>
                    Update Password
                    <CheckCircle2 size={18} />
                  </>
                )}
              </button>
            </form>
          )}

          {/* =================================================
              STEP 4
          ================================================= */}

          {step === 4 && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-6 text-center">
                <CheckCircle2
                  size={55}
                  className="mx-auto text-emerald-600 mb-4"
                />

                <h3 className="text-lg font-bold text-slate-800">
                  Password successfully updated
                </h3>

                <p className="mt-2 text-sm text-slate-500">
                  You can now use your new password to sign in to the Health
                  Records Management System.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate("/")}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3.5 transition"
              >
                Back to Login
              </button>
            </div>
          )}

          {/* FOOTER */}

          <p className="text-center text-xs text-slate-400 mt-10">
            City Health Office • Health Records Management System
          </p>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;
