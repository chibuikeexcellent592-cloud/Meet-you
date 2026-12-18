import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Moon,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import {
  loginAccount,
  loginAdminPortal,
  registerAccount,
  submitSuspendedAppealApi,
  updateMyProfile,
} from '../lib/apiClient';
import { safeCopyText } from '../lib/browserCompat';
import { ensureIdentityKeypair } from '../lib/crypto';
import { wsClient } from '../lib/wsClient';
import { BrandLogo } from './BrandLogo';
import { LegalPage } from './LegalPage';
import { formatPrivateNumber, type SiteConfig, type UserProfile } from '../types/meetyou';

export interface SuspendedBannerState {
  accountStatus: 'suspended' | 'banned';
  reason: string;
  identifier?: string;
}

interface AuthScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  siteConfig: SiteConfig;
  pendingInvite?: { number: string; refName?: string } | null;
  suspendedNotice?: SuspendedBannerState | null;
  initialAdminView?: boolean;
  onClearSuspendedNotice?: () => void;
  onOpenLegalPage?: (tab: 'terms' | 'privacy' | 'faq') => void;
  onAuthenticated: (user: UserProfile, siteConfig: SiteConfig, openAdmin?: boolean) => void;
}

type AuthScreenView = 'welcome' | 'register' | 'signin' | 'number-reveal' | 'admin' | 'suspended';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  darkMode,
  onToggleDarkMode,
  siteConfig,
  pendingInvite,
  suspendedNotice,
  initialAdminView = false,
  onClearSuspendedNotice,
  onOpenLegalPage,
  onAuthenticated,
}) => {
  const [view, setView] = useState<AuthScreenView>(() =>
    initialAdminView ? 'admin' : suspendedNotice ? 'suspended' : 'welcome',
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsErrorPulse, setTermsErrorPulse] = useState(false);

  const [suspendedState, setSuspendedState] = useState<SuspendedBannerState | null>(suspendedNotice || null);
  const [showAppealForm, setShowAppealForm] = useState(false);
  const [appealReason, setAppealReason] = useState('');
  const [appealSending, setAppealSending] = useState(false);
  const [appealSent, setAppealSent] = useState(false);

  // Secret 15-tap Admin unlock counter on app name
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  // Modals on welcome screen
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | 'faq' | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferNumber, setTransferNumber] = useState('');
  const [transferPassword, setTransferPassword] = useState('');

  // Standard auth inputs (Name + Password ONLY)
  const [nameInput, setNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [twoStepRequired, setTwoStepRequired] = useState(false);
  const [twoStepPin, setTwoStepPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Admin portal inputs (Email + Password)
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Post-registration 10-digit reveal state
  const [createdUser, setCreatedUser] = useState<UserProfile | null>(null);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [createdSiteConfig, setCreatedSiteConfig] = useState<SiteConfig>(siteConfig);
  const [copiedNumber, setCopiedNumber] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accent = siteConfig.accentColor || '#0284C7';
  const appName = siteConfig.appName || 'MEET YOU';
  const secretTapThreshold = Math.max(3, Math.min(50, siteConfig.adminSecretTapCount || 15));
  const secretTapTarget = siteConfig.adminSecretTapTarget || 'app_name';
  const isTapTarget = (target: NonNullable<SiteConfig['adminSecretTapTarget']>) => secretTapTarget === target;
  const maintenanceLocked = Boolean(siteConfig.maintenanceMode) && view !== 'admin';

  useEffect(() => {
    if (initialAdminView) {
      setView('admin');
    }
  }, [initialAdminView]);

  useEffect(() => {
    if (suspendedNotice) {
      setSuspendedState(suspendedNotice);
      setView('suspended');
    }
  }, [suspendedNotice]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleAppNameTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);

    if (tapCountRef.current >= secretTapThreshold) {
      tapCountRef.current = 0;
      setError(null);
      setTwoStepRequired(false);
      setTwoStepPin('');
      setView('admin');
      return;
    }

    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 4000);
  };

  const handleOpenRegister = () => {
    if (siteConfig.allowRegistrations === false) {
      setError('New account registrations are currently paused by administration.');
      return;
    }
    if (!acceptedTerms) {
      setTermsErrorPulse(true);
      setError(`Please accept ${appName}'s Terms of Use and Privacy Policy to continue.`);
      window.setTimeout(() => setTermsErrorPulse(false), 600);
      return;
    }
    setError(null);
    setTwoStepRequired(false);
    setTwoStepPin('');
    setView('register');
  };

  const submitRegistration = async (usePassword: boolean) => {
    if (loading) return;
    if (siteConfig.allowRegistrations === false) {
      setError('New account registrations are currently paused by administration.');
      return;
    }
    const cleanName = nameInput.trim();
    if (cleanName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (usePassword && passwordInput.length > 0 && passwordInput.length < 6) {
      setError('If setting a password, it must be at least 6 characters long.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await registerAccount({
        displayName: cleanName,
        password: usePassword ? passwordInput : '',
        deviceLabel: navigator.userAgent.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
      });
      let updatedUser = res.user;
      try {
        const identity = await ensureIdentityKeypair(res.user.uid);
        updatedUser = await updateMyProfile({ e2eePublicKey: identity.publicKeyString });
      } catch {
        // Non-fatal
      }
      setCreatedUser(updatedUser);
      setCreatedToken(res.token);
      setCreatedSiteConfig(res.siteConfig);
      setView('number-reveal');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRegistration(true);
  };

  const checkSuspendedError = (err: unknown, identifierValue: string): boolean => {
    const typed = err as Error & { accountStatus?: string; suspensionReason?: string };
    if (typed?.accountStatus === 'suspended' || typed?.accountStatus === 'banned') {
      setSuspendedState({
        accountStatus: typed.accountStatus,
        reason: typed.suspensionReason || 'Violation of platform community guidelines.',
        identifier: identifierValue,
      });
      setAppealSent(false);
      setShowAppealForm(false);
      setAppealReason('');
      setView('suspended');
      return true;
    }
    return false;
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const ident = nameInput.trim();
    try {
      const res = await loginAccount({
        identifier: ident,
        password: passwordInput,
        twoStepPin: twoStepRequired ? twoStepPin.trim() : undefined,
        deviceLabel: navigator.userAgent.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
      });
      if (res.requiresTwoStep) {
        setTwoStepRequired(true);
        setLoading(false);
        return;
      }
      if (!res.user || !res.token || !res.siteConfig) {
        throw new Error('Sign in failed.');
      }
      let syncedUser = res.user;
      try {
        const identity = await ensureIdentityKeypair(res.user.uid);
        if (syncedUser.e2eePublicKey !== identity.publicKeyString) {
          syncedUser = await updateMyProfile({ e2eePublicKey: identity.publicKeyString });
        }
      } catch {
        // ignore
      }
      void wsClient.connect(res.token);
      onAuthenticated(syncedUser, res.siteConfig, false);
    } catch (err) {
      if (!checkSuspendedError(err, ident)) {
        setError(err instanceof Error ? err.message : 'Invalid name/number or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTransferSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const ident = transferNumber.trim();
    try {
      const res = await loginAccount({
        identifier: ident,
        password: transferPassword,
        twoStepPin: twoStepRequired ? twoStepPin.trim() : undefined,
        deviceLabel: 'Transferred Device',
      });
      if (res.requiresTwoStep) {
        setTwoStepRequired(true);
        setLoading(false);
        return;
      }
      if (!res.user || !res.token || !res.siteConfig) {
        throw new Error('Unable to transfer account.');
      }
      let syncedUser = res.user;
      try {
        const identity = await ensureIdentityKeypair(res.user.uid);
        syncedUser = await updateMyProfile({ e2eePublicKey: identity.publicKeyString });
      } catch {
        // ignore
      }
      void wsClient.connect(res.token);
      setShowTransferModal(false);
      onAuthenticated(syncedUser, res.siteConfig, false);
    } catch (err) {
      if (checkSuspendedError(err, ident)) {
        setShowTransferModal(false);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to transfer account.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await loginAdminPortal({
        email: adminEmail.trim(),
        password: adminPassword,
      });
      void wsClient.connect(res.token);
      onAuthenticated(res.user, res.siteConfig, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Administrator sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAppealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealReason.trim()) return;
    setAppealSending(true);
    setError(null);
    try {
      await submitSuspendedAppealApi({
        identifier: suspendedState?.identifier || nameInput.trim() || 'Suspended Member',
        reason: appealReason.trim(),
      });
      setAppealSent(true);
      setShowAppealForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit review request.');
    } finally {
      setAppealSending(false);
    }
  };

  const handleCopyNumber = async () => {
    if (!createdUser?.privateNumber) return;
    const ok = await safeCopyText(createdUser.privateNumber);
    if (ok) {
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 2000);
    }
  };

  const handleContinueAfterReveal = () => {
    if (!createdUser) return;
    void wsClient.connect(createdToken || undefined);
    onAuthenticated(createdUser, createdSiteConfig, false);
  };

  return (
    <div className="min-h-app-screen flex flex-col bg-[#F4F6F8] dark:bg-[#0D1B2A] text-[#102A43] dark:text-white transition-colors pb-safe">
      <header className="px-5 pt-4 flex items-center justify-between shrink-0">
        {view !== 'welcome' && view !== 'number-reveal' && view !== 'suspended' ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setTwoStepRequired(false);
              setTwoStepPin('');
              setView('welcome');
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-[#16324F]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        ) : (
          <button
            type="button"
            onClick={() => (onOpenLegalPage ? onOpenLegalPage('faq') : setLegalModal('faq'))}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-[#16324F]"
          >
            <HelpCircle className="w-4 h-4" />
            FAQ
          </button>
        )}

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle theme"
          className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43] flex items-center justify-center text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#16324F]"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-6">
        {maintenanceLocked ? (
          <div className="w-full max-w-md bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl p-7 sm:p-9 text-center space-y-5 shadow-lg">
            <div className="flex flex-col items-center gap-3">
              <div
                onClick={isTapTarget('logo') ? handleAppNameTap : undefined}
                className={isTapTarget('logo') ? 'cursor-pointer select-none active:scale-95 transition-transform' : 'select-none'}
              >
                <BrandLogo
                  size="lg"
                  showWordmark={false}
                  logoUrl={siteConfig.logoUrl}
                  appName={appName}
                  accentColor={accent}
                />
              </div>
              <button
                type="button"
                onClick={isTapTarget('app_name') ? handleAppNameTap : undefined}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="font-display text-2xl font-extrabold tracking-tight select-none focus:outline-none"
              >
                {appName}
              </button>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={isTapTarget('maintenance_badge') ? handleAppNameTap : undefined}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold select-none"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Scheduled Maintenance</span>
              </button>

              <h1
                onClick={isTapTarget('headline') ? handleAppNameTap : undefined}
                style={{ textWrap: 'balance' }}
                className="font-display text-2xl font-bold text-[#102A43] dark:text-white leading-tight select-none"
              >
                {siteConfig.maintenanceTitle?.trim() || `${appName} is Under Maintenance`}
              </h1>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {siteConfig.maintenanceMessage ||
                  `${appName} is undergoing planned infrastructure upgrades. Your chats and media remain safely preserved and service will resume shortly.`}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              All messaging, calling, and sign-in actions are temporarily paused until maintenance completes.
            </div>
          </div>
        ) : (
        <>
        {view === 'suspended' && suspendedState && (
          <div className="w-full max-w-md bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 text-center space-y-5 shadow-lg">
            <div className="w-16 h-16 mx-auto rounded-full bg-red-500/15 text-red-500 flex items-center justify-center">
              <ShieldAlert className="w-9 h-9" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold text-[#102A43] dark:text-white leading-tight">
                This account is not allowed to use {appName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                {suspendedState.accountStatus === 'banned'
                  ? `Your account has been permanently restricted due to a policy violation.`
                  : `We noticed activity on this account that goes against ${appName}'s Terms of Service.`}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#1F2C34] text-left space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-red-500">
                Status: {suspendedState.accountStatus === 'banned' ? 'Banned' : 'Suspended'}
              </div>
              <p className="text-xs text-[#102A43] dark:text-slate-200 leading-relaxed">
                {suspendedState.reason}
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 text-xs text-left">
                {error}
              </div>
            )}

            {appealSent ? (
              <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-xs font-medium flex items-center gap-2 text-left">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Your review request has been submitted. Our safety team will review your account shortly.</span>
              </div>
            ) : showAppealForm ? (
              <form onSubmit={handleAppealSubmit} className="space-y-3 text-left">
                <textarea
                  required
                  rows={3}
                  maxLength={500}
                  value={appealReason}
                  onChange={(e) => setAppealReason(e.target.value)}
                  placeholder="Explain why you believe this restriction was a mistake..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-xs text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAppealForm(false)}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={appealSending}
                    className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    {appealSending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit Review'}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAppealForm(true)}
                className="w-full min-h-[48px] rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
              >
                Request a review
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClearSuspendedNotice?.();
                setSuspendedState(null);
                setError(null);
                setView('welcome');
              }}
              className="w-full min-h-[44px] rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1F2C34]"
            >
              Register or Sign In with Another Account
            </button>
          </div>
        )}

        {view === 'welcome' && (
          <div className="w-full max-w-md flex flex-col items-center text-center">
            <div className="flex flex-col items-center gap-2 py-2 px-4">
              {siteConfig.logoUrl && (
                <button
                  type="button"
                  onClick={isTapTarget('logo') ? handleAppNameTap : undefined}
                  className="select-none cursor-pointer focus:outline-none active:scale-95 transition-transform"
                >
                  <BrandLogo
                    size="lg"
                    showWordmark={false}
                    logoUrl={siteConfig.logoUrl}
                    appName={appName}
                    accentColor={accent}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={isTapTarget('app_name') ? handleAppNameTap : undefined}
                className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight select-none cursor-pointer focus:outline-none active:scale-95 transition-transform"
                style={{ color: darkMode ? '#87CEEB' : accent }}
              >
                {appName}
              </button>
            </div>

            <ul className="mt-8 w-full space-y-5 text-left">
              {siteConfig.welcomeBullets.map((bullet, idx) => (
                <li key={idx} className="flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-slate-500 dark:text-slate-400" />
                  <span className="text-[15px] leading-snug text-[#102A43] dark:text-slate-100 font-normal">
                    {bullet}
                  </span>
                </li>
              ))}
            </ul>

            <p
              onClick={isTapTarget('headline') ? handleAppNameTap : undefined}
              className="mt-9 text-lg font-medium text-slate-500 dark:text-slate-400 select-none"
            >
              {siteConfig.tagline || 'Be Private'}
            </p>

            {pendingInvite && (
              <div className="mt-4 w-full p-3 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/40 text-left flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                    Invited by {pendingInvite.refName || 'a friend'}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-tabular">
                    MEET YOU Number: {formatPrivateNumber(pendingInvite.number)}
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 w-full p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs flex items-center gap-2 text-left">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenRegister}
              style={{ backgroundColor: accent }}
              className="mt-6 w-full min-h-[52px] rounded-2xl text-white font-display font-semibold text-base shadow-sm hover:opacity-95 active:scale-[0.99] transition-all"
            >
              Register
            </button>

            <div
              className={`mt-5 w-full flex items-start gap-3 text-left transition-transform ${
                termsErrorPulse ? 'scale-[1.02]' : ''
              }`}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={acceptedTerms}
                aria-label="Accept Terms of Use and Privacy Policy"
                onClick={() => {
                  setAcceptedTerms((v) => !v);
                  if (error) setError(null);
                }}
                className={`mt-0.5 w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                  acceptedTerms
                    ? 'border-transparent text-white'
                    : termsErrorPulse
                      ? 'border-red-500 bg-red-50 dark:bg-red-950/30'
                      : 'border-slate-400 dark:border-slate-600 bg-transparent'
                }`}
                style={acceptedTerms ? { backgroundColor: accent } : undefined}
              >
                {acceptedTerms && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </button>
              <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                By joining, I accept {appName}&apos;s{' '}
                <button
                  type="button"
                  onClick={() => (onOpenLegalPage ? onOpenLegalPage('terms') : setLegalModal('terms'))}
                  style={{ color: darkMode ? '#87CEEB' : accent }}
                  className="font-medium hover:underline"
                >
                  Terms of Use
                </button>{' '}
                ,{' '}
                <button
                  type="button"
                  onClick={() => (onOpenLegalPage ? onOpenLegalPage('privacy') : setLegalModal('privacy'))}
                  style={{ color: darkMode ? '#87CEEB' : accent }}
                  className="font-medium hover:underline"
                >
                  Privacy Policy
                </button>
                , and{' '}
                <button
                  type="button"
                  onClick={() => (onOpenLegalPage ? onOpenLegalPage('faq') : setLegalModal('faq'))}
                  style={{ color: darkMode ? '#87CEEB' : accent }}
                  className="font-medium hover:underline"
                >
                  Website FAQ
                </button>
                .
              </p>
            </div>

            <div className="mt-9 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTwoStepRequired(false);
                  setTwoStepPin('');
                  setShowTransferModal(true);
                }}
                aria-label="Transfer data from old device"
                className="w-13 h-13 rounded-full bg-white dark:bg-[#16324F] border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[#102A43] dark:text-white hover:opacity-90 transition-opacity"
              >
                <QrCode className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTwoStepRequired(false);
                  setTwoStepPin('');
                  setShowTransferModal(true);
                }}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="text-sm font-medium hover:underline"
              >
                Transfer Data from Old device
              </button>
            </div>

            <div className="mt-10 flex flex-col items-center gap-2.5">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                If you already have an account please
              </p>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTwoStepRequired(false);
                  setTwoStepPin('');
                  setView('signin');
                }}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="min-h-[44px] px-7 py-2 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/30 dark:border-slate-700 text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                Sign in
              </button>
            </div>
          </div>
        )}

        {view === 'register' && (
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="text-center space-y-1.5">
              <button
                type="button"
                onClick={handleAppNameTap}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="inline-flex items-center justify-center gap-2 font-display text-2xl font-extrabold tracking-tight"
              >
                {siteConfig.logoUrl && (
                  <BrandLogo
                    size="sm"
                    showWordmark={false}
                    logoUrl={siteConfig.logoUrl}
                    appName={appName}
                    accentColor={accent}
                  />
                )}
                <span>{appName}</span>
              </button>
              <h1 className="font-display text-xl font-bold text-[#102A43] dark:text-white">
                Create Account
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose any display name to receive your personal 10-digit MEET YOU Number. Password is optional.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Your Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={48}
                    autoFocus
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Enter any name you want"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200">
                    Password <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void submitRegistration(false)}
                    style={{ color: darkMode ? '#87CEEB' : accent }}
                    className="text-xs font-semibold hover:underline"
                  >
                    Skip password
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Optional (min 6 chars) or leave blank"
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: accent }}
                className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    Create Account &amp; Get 10-Digit Number
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {!passwordInput && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void submitRegistration(false)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#16324F]"
                >
                  Skip Password &amp; Continue Instantly
                </button>
              )}
            </form>

            <div className="text-center text-xs text-slate-500 dark:text-slate-400">
              Already registered?{' '}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTwoStepRequired(false);
                  setTwoStepPin('');
                  setView('signin');
                }}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="font-semibold hover:underline"
              >
                Sign in
              </button>
            </div>
          </div>
        )}

        {view === 'number-reveal' && createdUser && (
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-6">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" style={{ color: darkMode ? '#87CEEB' : accent }} />
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-[#102A43] dark:text-white">
                Welcome, {createdUser.displayName}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Your account is ready. Share your 10-digit {appName} Number below so friends can chat and call with you.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                Your 10-Digit {appName} Number
              </div>
              <div
                className="font-mono-tabular text-3xl font-bold tracking-wider"
                style={{ color: darkMode ? '#87CEEB' : accent }}
              >
                {formatPrivateNumber(createdUser.privateNumber)}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyNumber()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#16324F] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white hover:opacity-90"
              >
                {copiedNumber ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied Number
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Number
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={handleContinueAfterReveal}
              style={{ backgroundColor: accent }}
              className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95"
            >
              Start Chatting
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {view === 'signin' && (
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="text-center space-y-1.5">
              <button
                type="button"
                onClick={handleAppNameTap}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="inline-flex items-center justify-center gap-2 font-display text-2xl font-extrabold tracking-tight"
              >
                {siteConfig.logoUrl && (
                  <BrandLogo
                    size="sm"
                    showWordmark={false}
                    logoUrl={siteConfig.logoUrl}
                    appName={appName}
                    accentColor={accent}
                  />
                )}
                <span>{appName}</span>
              </button>
              <h1 className="font-display text-xl font-bold text-[#102A43] dark:text-white">
                Sign in to your account
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Use your Name or 10-digit MEET YOU Number (leave password blank if you skipped it).
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSignInSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Name or 10-Digit Number
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Your name or 10-digit number"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Password <span className="font-normal text-slate-400">(if set)</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Password (leave blank if skipped)"
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {twoStepRequired && (
                <div>
                  <label className="block text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] mb-1.5">
                    Two-Step Verification 6-Digit PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    value={twoStepPin}
                    onChange={(e) => setTwoStepPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter your 6-digit PIN"
                    className="w-full px-4 py-3 rounded-xl border border-[#87CEEB] bg-[#EAF7FC]/60 dark:bg-[#0D1B2A] font-mono-tabular text-sm tracking-widest text-[#102A43] dark:text-white focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: accent }}
                className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="text-center text-xs text-slate-500 dark:text-slate-400">
              Need a new number?{' '}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTwoStepRequired(false);
                  setTwoStepPin('');
                  setAcceptedTerms(true);
                  setView('register');
                }}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="font-semibold hover:underline"
              >
                Register
              </button>
            </div>
          </div>
        )}

        {view === 'admin' && (
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                <ShieldCheck className="w-4 h-4" />
                <span>{appName} Administration</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-[#102A43] dark:text-white">
                Administrator Sign In
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in with your administrator email and password to manage accounts, moderation, and live website settings.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Admin Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoFocus
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@domain.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: accent }}
                className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Access Admin Console'}
              </button>
            </form>
          </div>
        )}
        </>
        )}
      </main>

      <footer
        onClick={isTapTarget('footer') ? handleAppNameTap : undefined}
        className="pb-5 px-6 text-center text-[11px] text-slate-400 select-none"
      >
        {siteConfig.footerText || `${appName} Communication Platform`}
      </footer>

      {legalModal && (
        <LegalPage
          initialTab={legalModal}
          siteConfig={siteConfig}
          onBack={() => setLegalModal(null)}
        />
      )}

      {showTransferModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setShowTransferModal(false)}
        >
          <div
            className="max-w-md w-full bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5" style={{ color: darkMode ? '#87CEEB' : accent }} />
                <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">
                  Transfer Data from Old Device
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#16324F]"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Enter your 10-digit {appName} Number and account password from your previous device to restore your chats and contacts on this device.
            </p>
            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <form onSubmit={handleTransferSignIn} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">10-Digit Number</label>
                <input
                  type="text"
                  required
                  value={transferNumber}
                  onChange={(e) => setTransferNumber(e.target.value)}
                  placeholder="e.g. 584 920 1736"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm font-mono-tabular text-[#102A43] dark:text-white placeholder:text-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">Password (if set)</label>
                <input
                  type="password"
                  value={transferPassword}
                  onChange={(e) => setTransferPassword(e.target.value)}
                  placeholder="Account password (leave blank if skipped)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
                />
              </div>
              {twoStepRequired && (
                <div>
                  <label className="block text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] mb-1">
                    Two-Step Verification 6-Digit PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    value={twoStepPin}
                    onChange={(e) => setTwoStepPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter your 6-digit PIN"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#87CEEB] bg-[#EAF7FC]/60 dark:bg-[#0D1B2A] font-mono-tabular text-sm tracking-widest text-[#102A43] dark:text-white placeholder:text-slate-400"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: accent }}
                className="w-full py-2.5 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Restore Account & Sync'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
