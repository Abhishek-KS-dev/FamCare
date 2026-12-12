/**
 * Authentication landing screen (Sign In, Create Account, Email Verification pending/confirm,
 * Forgot Password, and Set New Password) rendered by `App.tsx` when no user is signed in.
 * Handles `?verify=<token>` and `?reset=<token>` query parameters on load and stores session
 * JWTs in memory via `setAuthToken`.
 */
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSearch,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ScanBarcode,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ApiError, api, setAuthToken, type AuthUser } from '../services/api.ts';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

export type AuthView = 'login' | 'register' | 'verify_pending' | 'forgot' | 'reset';

const AUTH_BOTANICAL_IMAGE = '/src/assets/images/nutritrack_auth_botanical_1795438448517.jpg';

/**
 * Removes `verify` and `reset` query parameters from the browser address bar without triggering
 * a page reload so single-use tokens are not left in browser history.
 */
function stripAuthParamsFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('verify') && !url.searchParams.has('reset')) return;
  url.searchParams.delete('verify');
  url.searchParams.delete('reset');
  const nextSearch = url.searchParams.toString();
  const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`;
  window.history.replaceState({}, '', nextUrl);
}

/**
 * Displays the product-led split-screen authentication experience supporting email-verified sign in,
 * household registration, verification email resend with 30-second cooldown, forgot-password
 * requests, and URL-token verification/reset flows (`?verify=` / `?reset=`).
 */
export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [view, setView] = useState<AuthView>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [familyName, setFamilyName] = useState('');
  const [currency, setCurrency] = useState('USD');

  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [verifyingFromUrl, setVerifyingFromUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  // Prevent React StrictMode double-effect from calling the single-use verify endpoint twice.
  const handledUrlTokenRef = useRef(false);

  useEffect(() => {
    if (handledUrlTokenRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify')?.trim();
    const resetParam = params.get('reset')?.trim();

    if (verifyToken) {
      handledUrlTokenRef.current = true;
      stripAuthParamsFromUrl();
      setView('login');
      setError(null);
      setNotice(null);
      setVerifyingFromUrl(true);
      api
        .verifyEmail(verifyToken)
        .then((res) => {
          setNotice(res.message || 'Email verified successfully. You can now sign in.');
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Unable to verify email link.');
        })
        .finally(() => {
          setVerifyingFromUrl(false);
        });
    } else if (resetParam) {
      handledUrlTokenRef.current = true;
      stripAuthParamsFromUrl();
      setResetToken(resetParam);
      setView('reset');
      setError(null);
      setNotice(null);
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const switchView = (nextView: AuthView) => {
    setView(nextView);
    setError(null);
    setNotice(null);
    setUnverifiedLoginEmail(null);
    setShowPassword(false);
    setEmailTouched(false);
    setPasswordTouched(false);
    setCapsLockOn(false);
  };

  const handlePasswordKeyEvent = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);
    setUnverifiedLoginEmail(null);
    setLoading(true);
    try {
      if (view === 'register') {
        const cleanEmail = email.trim();
        const res = await api.register({
          name: name.trim(),
          email: cleanEmail,
          password,
          familyName: familyName.trim() || undefined,
          currency,
        });
        setPendingVerifyEmail(res.email || cleanEmail);
        setResendCooldown(30);
        setPassword('');
        setView('verify_pending');
      } else {
        const cleanEmail = email.trim();
        const res = await api.login({ email: cleanEmail, password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedLoginEmail(email.trim());
      }
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async (targetEmail: string) => {
    if (!targetEmail || resending || resendCooldown > 0) return;
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.resendVerification(targetEmail);
      setNotice(res.message);
      setResendCooldown(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await api.forgotPassword(email.trim());
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset link.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter them.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.resetPassword({ token: resetToken, newPassword });
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setView('login');
      setNotice(res.message || 'Your password has been reset. You can now sign in.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  const showModeTabs = view === 'login' || view === 'register';
  const emailTrimmed = email.trim();
  const emailInvalid =
    emailTouched && emailTrimmed.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);
  const passwordTooShort = passwordTouched && password.length > 0 && password.length < 8;
  const hasMinLength = password.length >= 8;
  const hasLetterAndNumber = /[a-zA-Z]/.test(password) && /\d/.test(password);

  return (
    <div className="min-h-dvh relative overflow-x-hidden bg-gradient-to-br from-[#ecfdf5] via-[#e2f8f1] to-[#ccf2e8] flex flex-col justify-between">
      {/* Soft gradient mesh accents */}
      <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-teal-300/25 blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 -right-20 w-80 h-80 rounded-full bg-emerald-300/25 blur-3xl pointer-events-none" />

      {/* Mobile & Tablet Compact Branded Header (< lg) */}
      <header className="lg:hidden relative z-10 border-b border-teal-200/70 bg-white/40 backdrop-blur-sm px-4 py-3.5">
        <div className="max-w-md mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/logofam.png" alt="FamCare" className="w-9 h-9 object-contain shrink-0" />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold tracking-tight text-[#0b2e2a] leading-tight">
                FamCare
              </p>
              <p className="text-xs text-[#134e4a] truncate">
                Know what&apos;s safe on every plate
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/85 border border-teal-200 text-[11px] font-semibold text-[#0f766e] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Family Safe</span>
          </span>
        </div>
      </header>

      {/* Desktop Top-Left Brand Mark (lg+) */}
      <header className="hidden lg:flex relative z-10 w-full max-w-[1520px] mx-auto px-8 pt-5 pb-2 items-center">
        <div className="flex items-center gap-2.5 auth-fade-rise">
          <img src="/logofam.png" alt="FamCare" className="w-10 h-10 object-contain" />
          <span className="font-display text-xl font-bold tracking-tight text-[#0b2e2a]">
            FamCare
          </span>
        </div>
      </header>

      {/* Full-Viewport Centered Stage */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-4 sm:px-6 lg:px-8">
        {/* Compact Hero Copy + Chips above card for 1024px–1279px (lg only, hidden on xl+) */}
        <div className="hidden lg:flex xl:hidden flex-col items-center text-center max-w-lg mb-4 space-y-2.5 auth-fade-rise">
          <h1 className="font-display text-2xl font-bold text-[#0b2e2a] tracking-tight">
            Know what&apos;s safe on every plate
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/85 border border-teal-200/80 text-[11px] font-semibold text-[#0f5148] shadow-xs">
              <ScanBarcode className="w-3 h-3 text-[#0f766e]" />
              <span>Barcode scan</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/85 border border-teal-200/80 text-[11px] font-semibold text-[#0f5148] shadow-xs">
              <FileSearch className="w-3 h-3 text-[#0f766e]" />
              <span>OCR labels</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/85 border border-teal-200/80 text-[11px] font-semibold text-[#0f5148] shadow-xs">
              <ShieldCheck className="w-3 h-3 text-[#0f766e]" />
              <span>Family allergy checks</span>
            </span>
          </div>
        </div>

        {/* Symmetric 3-column stage on xl+ keeps Auth Card dead-center in viewport */}
        <div className="w-full max-w-[1520px] mx-auto flex justify-center xl:grid xl:grid-cols-[1fr_minmax(440px,468px)_1fr] xl:items-center xl:gap-8">
          {/* Left Stage Copy (xl+) */}
          <div className="hidden xl:flex flex-col justify-center space-y-5 pr-4 auth-fade-rise">
            <div className="space-y-3 max-w-md">
              <h1 className="font-display text-4xl font-bold text-[#0b2e2a] leading-[1.12] tracking-tight [text-wrap:balance]">
                Know what&apos;s safe on every plate
              </h1>
              <p className="text-base text-[#134e4a] leading-relaxed">
                Instant barcode &amp; label checks tailored to your family&apos;s allergies, nutrition goals, and monthly grocery budget.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/85 border border-teal-200/80 text-xs font-semibold text-[#0f5148] shadow-xs">
                <ScanBarcode className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>Barcode scan</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/85 border border-teal-200/80 text-xs font-semibold text-[#0f5148] shadow-xs">
                <FileSearch className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>OCR labels</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/85 border border-teal-200/80 text-xs font-semibold text-[#0f5148] shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>Family allergy checks</span>
              </span>
            </div>
          </div>

          {/* Center Authentication Card */}
          <div className="w-full max-w-[468px] mx-auto bg-white/95 backdrop-blur-md rounded-3xl border border-teal-200/70 shadow-dropdown p-6 sm:p-8 auth-fade-rise">
          {/* Modern Segmented Control with Sliding Active Indicator */}
          {showModeTabs && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="relative grid grid-cols-2 p-1 bg-[var(--color-surface-100)] border border-[var(--color-surface-200)] rounded-2xl mb-6"
            >
              <span
                aria-hidden="true"
                className={`absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-xl bg-white shadow-xs transition-transform duration-200 ease-out ${
                  view === 'register' ? 'translate-x-full' : 'translate-x-0'
                }`}
              />
              <button
                type="button"
                role="tab"
                aria-selected={view === 'login'}
                onClick={() => switchView('login')}
                className={`relative z-10 py-2 px-4 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                  view === 'login'
                    ? 'text-[var(--color-primary-800)]'
                    : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'register'}
                onClick={() => switchView('register')}
                className={`relative z-10 py-2 px-4 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                  view === 'register'
                    ? 'text-[var(--color-primary-800)]'
                    : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {verifyingFromUrl && (
            <div
              role="status"
              aria-live="polite"
              className="mb-5 p-3.5 rounded-2xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-sm text-[var(--color-primary-800)] flex items-center gap-2.5"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Verifying your email address...</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="mb-5 p-3.5 rounded-2xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-sm text-[var(--color-success-700)] flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-5 p-3.5 rounded-2xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-sm text-[var(--color-danger-700)] space-y-2.5"
            >
              <p className="font-medium">{error}</p>
              {unverifiedLoginEmail && (
                <button
                  type="button"
                  disabled={resending || resendCooldown > 0}
                  onClick={() => void handleResendVerification(unverifiedLoginEmail)}
                  className="btn-secondary text-xs py-1.5 px-3 w-full sm:w-auto"
                >
                  {resending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {resending
                      ? 'Sending verification email...'
                      : resendCooldown > 0
                        ? `Resend verification email (${resendCooldown}s)`
                        : 'Resend verification email'}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Verify Pending View (shown right after registration) */}
          {view === 'verify_pending' && (
            <div className="space-y-5 auth-fade-rise">
              <div className="w-11 h-11 rounded-2xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-[var(--color-primary-700)] flex items-center justify-center">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                  Check your email to verify your account
                </h2>
                <p className="text-sm text-[var(--color-surface-600)] leading-relaxed">
                  We sent a verification link to{' '}
                  <span className="font-semibold text-[var(--color-surface-900)]">{pendingVerifyEmail}</span>.
                  Open the link in your inbox (expires in 24 hours) before signing in.
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={resending || resendCooldown > 0}
                  onClick={() => void handleResendVerification(pendingVerifyEmail)}
                  className="btn-secondary w-full py-2.5 min-h-[44px]"
                >
                  {resending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>
                    {resending
                      ? 'Sending email...'
                      : resendCooldown > 0
                        ? `Resend email (${resendCooldown}s)`
                        : 'Resend email'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="btn-ghost w-full py-2.5 min-h-[44px]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            </div>
          )}

          {/* Forgot Password Request View */}
          {view === 'forgot' && (
            <div className="auth-fade-rise">
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                Reset your password
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-5">
                Enter your email address and we will send you a single-use link to set a new password.
              </p>

              <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="forgot-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="input pl-10 py-2.5"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 min-h-[44px] rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#0f766e] to-[#059669] hover:from-[#115e59] hover:to-[#047857] active:scale-[0.99] transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending reset link...</span>
                    </>
                  ) : (
                    <>
                      <span>Send Reset Link</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={() => switchView('login')}
                className="btn-ghost w-full mt-3 py-2 min-h-[44px]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {/* Set New Password View (?reset=<token>) */}
          {view === 'reset' && (
            <div className="auth-fade-rise">
              <div className="w-10 h-10 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-[var(--color-primary-700)] flex items-center justify-center mb-4">
                <KeyRound className="w-5 h-5" />
              </div>
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                Set a new password
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-5">
                Choose a new password of at least 8 characters for your FamCare account.
              </p>

              <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
                <div>
                  <label htmlFor="reset-password" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reset-password"
                      type={showResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="input pl-10 pr-10 py-2.5"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showResetPassword}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--color-surface-500)] hover:text-[var(--color-surface-800)] cursor-pointer"
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reset-confirm-password"
                      type={showResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="input pl-10 py-2.5"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !resetToken}
                  className="w-full py-2.5 px-4 min-h-[44px] rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#0f766e] to-[#059669] hover:from-[#115e59] hover:to-[#047857] active:scale-[0.99] transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Updating password...</span>
                    </>
                  ) : (
                    <>
                      <span>Update Password</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={() => switchView('login')}
                className="btn-ghost w-full mt-3 py-2 min-h-[44px]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {/* Login / Registration View */}
          {showModeTabs && (
            <div key={view} className="auth-fade-rise">
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1">
                {view === 'login' ? 'Welcome back' : 'Set up your household'}
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-5">
                {view === 'login'
                  ? 'Sign in to access your family profiles, food analyses, and budget.'
                  : 'Create a FamCare account to manage dietary profiles and grocery budgets.'}
              </p>

              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3.5">
                {view === 'register' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Full Name
                    </label>
                    <div className="relative">
                      <UserRound className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-name"
                        type="text"
                        autoComplete="name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="input pl-10 py-2.5"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      required
                      aria-invalid={emailInvalid || undefined}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => setEmailTouched(true)}
                      placeholder="you@example.com"
                      className={`input pl-10 py-2.5 ${emailInvalid ? 'border-[var(--color-danger-500)]' : ''}`}
                    />
                  </div>
                  {emailInvalid && (
                    <p aria-live="polite" className="mt-1 text-xs text-[var(--color-danger-700)]">
                      Enter a valid email address (e.g. you@example.com).
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--color-surface-700)]">
                      Password
                    </label>
                    {view === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchView('forgot')}
                        className="text-xs font-semibold text-[var(--color-primary-700)] hover:text-[var(--color-primary-800)] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={view === 'register' ? 'new-password' : 'current-password'}
                      required
                      minLength={8}
                      aria-invalid={passwordTooShort || undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onBlur={() => setPasswordTouched(true)}
                      onKeyDown={handlePasswordKeyEvent}
                      onKeyUp={handlePasswordKeyEvent}
                      placeholder={view === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                      className={`input pl-10 pr-10 py-2.5 ${passwordTooShort ? 'border-[var(--color-danger-500)]' : ''}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--color-surface-500)] hover:text-[var(--color-surface-800)] hover:bg-[var(--color-surface-100)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {capsLockOn && (
                    <p aria-live="polite" className="mt-1 text-xs text-[var(--color-warning-700)] font-medium">
                      Caps Lock is on
                    </p>
                  )}

                  {passwordTooShort && view === 'login' && (
                    <p aria-live="polite" className="mt-1 text-xs text-[var(--color-danger-700)]">
                      Password must be at least 8 characters.
                    </p>
                  )}

                  {view === 'register' && (
                    <ul className="mt-2 space-y-1 text-xs text-[var(--color-surface-600)]" aria-live="polite">
                      <li className={`flex items-center gap-1.5 ${hasMinLength ? 'text-[var(--color-success-700)] font-medium' : ''}`}>
                        <Check className={`w-3.5 h-3.5 ${hasMinLength ? 'opacity-100' : 'opacity-35'}`} />
                        <span>At least 8 characters</span>
                      </li>
                      <li className={`flex items-center gap-1.5 ${hasLetterAndNumber ? 'text-[var(--color-success-700)] font-medium' : ''}`}>
                        <Check className={`w-3.5 h-3.5 ${hasLetterAndNumber ? 'opacity-100' : 'opacity-35'}`} />
                        <span>Mix of letters and numbers recommended</span>
                      </li>
                    </ul>
                  )}
                </div>

                {view === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="auth-family" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                        Family Group Name
                      </label>
                      <input
                        id="auth-family"
                        type="text"
                        value={familyName}
                        onChange={(e) => setFamilyName(e.target.value)}
                        placeholder="Rivera Household"
                        className="input py-2.5"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-currency" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                        Currency
                      </label>
                      <select
                        id="auth-currency"
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        className="input py-2.5"
                      >
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                        <option value="INR">INR (₹)</option>
                        <option value="CAD">CAD (CA$)</option>
                        <option value="AUD">AUD (A$)</option>
                      </select>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 py-2.5 px-4 min-h-[44px] rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#0f766e] to-[#059669] hover:from-[#115e59] hover:to-[#047857] active:scale-[0.99] transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{view === 'login' ? 'Signing in...' : 'Creating account...'}</span>
                    </>
                  ) : (
                    <>
                      <span>{view === 'login' ? 'Sign In' : 'Create Household Account'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* Privacy Footer with Lock Icon */}
          <div className="mt-5 pt-4 border-t border-[var(--color-surface-200)] flex items-start gap-2 text-xs text-[var(--color-surface-500)] leading-relaxed">
            <Lock className="w-3.5 h-3.5 text-[var(--color-surface-400)] shrink-0 mt-0.5" />
            <p>
              No medical reports are required or stored. Family health profiles use manually entered allergies and preferences protected by authenticated access.
            </p>
          </div>
        </div>

        {/* Right Stage Food Photo + Floating Sample Screening Card (xl+) */}
        <div className="hidden xl:flex flex-col justify-center pl-4 auth-fade-rise">
          <div className="relative max-w-sm ml-auto w-full">
            <div className="relative h-64 rounded-3xl overflow-hidden border border-white/80 shadow-card bg-emerald-100/70">
              {!imgFailed && (
                <img
                  src={AUTH_BOTANICAL_IMAGE}
                  alt="Fresh whole oats, herbs, sliced green apple, and walnuts on pale stone"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={() => setImgLoaded(true)}
                  onError={() => setImgFailed(true)}
                  className={`w-full h-full object-cover transition-opacity duration-300 ${
                    imgLoaded ? 'opacity-90' : 'opacity-0'
                  }`}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-tr from-[#0f766e]/20 via-transparent to-white/15 pointer-events-none" />
            </div>

            {/* Floating Product Preview Card (fictional sample data, xl+ only) */}
            <div
              aria-hidden="true"
              className="absolute -bottom-5 -left-6 w-72 rounded-2xl bg-white/95 backdrop-blur-md border border-teal-200/80 shadow-dropdown p-3.5 space-y-2 auth-float"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-surface-500)]">
                    Sample Screening
                  </p>
                  <p className="text-xs font-bold text-[var(--color-surface-900)] truncate">
                    Wholegrain Oat Crackers
                  </p>
                </div>
                <span className="badge badge-success text-[10px] shrink-0">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Safe for Maya</span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="badge badge-warning text-[10px]">
                  <AlertTriangle className="w-3 h-3" />
                  <span>Contains milk</span>
                </span>
                <span className="text-[10px] font-medium text-[var(--color-surface-500)]">
                  Nutri-Score B · 2.4g sugar
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      </main>

      {/* Slim Bottom Trust Footer (lg+) */}
      <footer className="hidden lg:flex relative z-10 w-full max-w-[1520px] mx-auto px-8 pb-4 pt-3 border-t border-teal-900/10 items-center justify-center gap-8 text-xs text-[#134e4a]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0f766e] shrink-0" />
          <span>Deterministic backend allergy checks — private profiles stay out of external AI.</span>
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#0f766e] shrink-0" />
          <span>Verified Open Food Facts &amp; IFCT data — missing nutrients are always flagged.</span>
        </div>
      </footer>
    </div>
  );
}
