/**
 * Authentication landing screen (Sign In, Create Account, Email Verification pending/confirm,
 * Forgot Password, and Set New Password) rendered by `App.tsx` when no user is signed in.
 * Handles `?verify=<token>` and `?reset=<token>` query parameters on load and stores session
 * JWTs in memory via `setAuthToken`.
 */
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Leaf,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api, setAuthToken, type AuthUser } from '../services/api.ts';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

type AuthView = 'login' | 'register' | 'verify_pending' | 'forgot' | 'reset';

const AUTH_BOTANICAL_IMAGE = '/src/assets/images/nutritrack_auth_botanical_1795438448517.jpg';

/**
 * Removes `verify` and `reset` query parameters from the browser address bar without triggering
 * a page reload so single-use tokens are not left in browser history.
 *
 * @returns Nothing.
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
 * Displays the split-screen authentication experience supporting email-verified sign in,
 * household registration, verification email resend with 30-second cooldown, forgot-password
 * requests, and URL-token verification/reset flows (`?verify=` / `?reset=`).
 *
 * @param props - Contains `onAuthenticated` callback invoked with the verified user profile on login.
 * @returns JSX element for the authentication page.
 */
export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [view, setView] = useState<AuthView>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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

  // Prevent React StrictMode double-effect from calling the single-use verify endpoint twice.
  const handledUrlTokenRef = useRef(false);

  // On initial page load, inspect URL search params for `?verify=<token>` or `?reset=<token>`.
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

  // Tick down the 30-second resend verification cooldown once per second while active.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  /**
   * Switches between login, registration, and forgot/pending views while resetting stale alerts.
   *
   * @param nextView - Target auth sub-view.
   * @returns Nothing.
   */
  const switchView = (nextView: AuthView) => {
    setView(nextView);
    setError(null);
    setNotice(null);
    setUnverifiedLoginEmail(null);
  };

  /**
   * Submits Login or Create Account to the backend. Registration stops on a verification prompt
   * (`verify_pending`), while login stores the returned JWT in memory or surfaces an unverified prompt.
   *
   * @param e - Form submission event.
   * @returns Promise resolving after the request finishes.
   */
  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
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

  /**
   * Requests a new verification email for either a newly registered address or an unverified
   * login attempt, enforcing a 30-second UI cooldown after each send.
   *
   * @param targetEmail - Email address that needs a verification link.
   * @returns Promise resolving after the resend call completes.
   */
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

  /**
   * Submits a forgot-password email request and displays the backend confirmation message.
   *
   * @param e - Form submission event.
   * @returns Promise resolving once the request finishes.
   */
  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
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

  /**
   * Validates the new password fields (minimum 8 characters and exact match) and calls
   * `api.resetPassword` with the `?reset=<token>` value captured from the URL.
   *
   * @param e - Form submission event.
   * @returns Promise resolving after password reset completes.
   */
  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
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

  return (
    <div className="min-h-screen bg-[var(--color-surface-50)] flex flex-col lg:flex-row">
      {/* Left Editorial Column */}
      <div className="relative lg:w-[46%] xl:w-[48%] min-h-[260px] lg:min-h-screen bg-[#0c2623] overflow-hidden flex flex-col justify-between p-8 lg:p-12">
        {!imgFailed && (
          <img
            src={AUTH_BOTANICAL_IMAGE}
            alt="Fresh whole oats, herbs, sliced green apple, and walnuts on pale stone"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#081d1a]/95 via-[#0b2723]/70 to-[#0f3630]/45" />

        <div className="relative z-10 flex items-center gap-2.5 text-white">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[var(--color-primary-500)] to-[var(--color-primary-700)] flex items-center justify-center shadow-sm">
            <img src="/logofam.png" alt="FamCare" className="w-14 h-14 object-contain" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight">FamCare</span>
        </div>

        <div className="relative z-10 max-w-md space-y-6 mt-10 lg:mt-0">
          <h1 className="font-display text-3xl lg:text-4xl font-bold text-white leading-tight [text-wrap:balance]">
            Transparent food analysis for every member of your household.
          </h1>
          <p className="text-sm lg:text-base text-teal-100/90 leading-relaxed">
            Scan packaged barcodes via Open Food Facts, verify ingredient labels with OCR, screen family allergies deterministically, and track monthly grocery spending in one workspace.
          </p>

          <div className="pt-4 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-teal-100/90">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--color-primary-300)] shrink-0 mt-0.5" />
              <span>Deterministic backend allergy checks—private family profiles are never sent to external AI.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[var(--color-primary-300)] shrink-0 mt-0.5" />
              <span>Verified Open Food Facts data only—missing nutrients and ingredients are always flagged.</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md card p-7 sm:p-8">
          {showModeTabs && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="flex items-center gap-1 p-1 bg-[var(--color-surface-100)] border border-[var(--color-surface-200)] rounded-xl mb-7"
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'login'}
                onClick={() => switchView('login')}
                className={`flex-1 py-2 px-4 text-sm font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  view === 'login'
                    ? 'bg-white text-[var(--color-primary-800)] shadow-xs'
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
                className={`flex-1 py-2 px-4 text-sm font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  view === 'register'
                    ? 'bg-white text-[var(--color-primary-800)] shadow-xs'
                    : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {verifyingFromUrl && (
            <div className="mb-5 p-3.5 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-sm text-[var(--color-primary-800)] flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Verifying your email address...</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-sm text-[var(--color-success-700)] flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-sm text-[var(--color-danger-700)] space-y-2.5"
            >
              <p>{error}</p>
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
            <div className="space-y-5">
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
                  className="btn-secondary w-full py-2.5"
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
                  className="btn-ghost w-full py-2.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            </div>
          )}

          {/* Forgot Password Request View */}
          {view === 'forgot' && (
            <div>
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                Reset your password
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-6">
                Enter your email address and we will send you a single-use link to set a new password.
              </p>

              <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="input py-2.5"
                  />
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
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
                className="btn-ghost w-full mt-3 py-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {/* Set New Password View (?reset=<token>) */}
          {view === 'reset' && (
            <div>
              <div className="w-10 h-10 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-[var(--color-primary-700)] flex items-center justify-center mb-4">
                <KeyRound className="w-5 h-5" />
              </div>
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                Set a new password
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-6">
                Choose a new password of at least 8 characters for your FamCare account.
              </p>

              <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
                <div>
                  <label htmlFor="reset-password" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    New Password
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="input py-2.5"
                  />
                </div>

                <div>
                  <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    id="reset-confirm-password"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="input py-2.5"
                  />
                </div>

                <button type="submit" disabled={loading || !resetToken} className="btn-primary w-full py-2.5">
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
                className="btn-ghost w-full mt-3 py-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {/* Login / Registration View */}
          {showModeTabs && (
            <>
              <h2 className="font-display text-2xl font-bold text-[var(--color-surface-900)] mb-1.5">
                {view === 'login' ? 'Welcome back' : 'Set up your household'}
              </h2>
              <p className="text-sm text-[var(--color-surface-600)] mb-6">
                {view === 'login'
                  ? 'Sign in to access your family profiles, food analyses, and budget records.'
                  : 'Create a FamCare account to manage family dietary profiles and grocery budgets.'}
              </p>

              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
                {view === 'register' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="input py-2.5"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="input py-2.5"
                  />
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
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={view === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                    className="input py-2.5"
                  />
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

                <button type="submit" disabled={loading} className="btn-primary w-full mt-2 py-2.5">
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
            </>
          )}

          <p className="mt-6 pt-5 border-t border-[var(--color-surface-200)] text-xs text-[var(--color-surface-500)] leading-relaxed">
            No medical reports are required or stored. Family health profiles use manually entered allergies and dietary preferences protected by authenticated access control.
          </p>
        </div>
      </div>
    </div>
  );
}
