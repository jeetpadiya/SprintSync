"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { authApi } from "@/features/auth/api/auth-api";
import { useAuthStore } from "@/store/useAuthStore";
import { ApiError } from "@/lib/api-client";
import { loginSchema, LoginFormData } from "@/lib/schemas/auth.schema";
import { getPostAuthPath } from "@/lib/auth-routing";
import { GoogleAuthButton } from "@/features/auth/components/google-auth-button";
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/features/auth/components/turnstile-widget";
import { KeyRound, Layers, Loader2, Mail, RotateCw } from "lucide-react";

type LoginMode = "password" | "otp";

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function LoginForm() {
  const router = useRouter();
  const { user, setUser, isAuthenticated, isLoading } = useAuthStore();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mode, setMode] = useState<LoginMode>("password");

  // Email OTP state + 2-minute (120s) resend timer backed by target timestamp
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpStep, setOtpStep] = useState<"email" | "code">("email");
  const [resendUntilMs, setResendUntilMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  // If user is already authenticated, redirect intelligently based on setup state
  useEffect(() => {
    if (!isLoading && isAuthenticated && user) {
      router.replace(getPostAuthPath(user));
    }
  }, [isAuthenticated, isLoading, user, router]);

  // Live 2-minute resend timer (drift-free using target epoch timestamp)
  useEffect(() => {
    if (!resendUntilMs) {
      setSecondsLeft(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(
        0,
        Math.ceil((resendUntilMs - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setResendUntilMs(null);
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 500);
    return () => clearInterval(timer);
  }, [resendUntilMs]);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onPasswordSubmit = async (data: LoginFormData) => {
    if (isTurnstileEnabled && !turnstileToken) {
      toast.error("Please complete the verification check");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authApi.login({
        ...data,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      setUser(response.user);
      toast.success("Logged in", {
        description: response.user.email,
      });
      router.replace(getPostAuthPath(response.user));
    } catch (error) {
      setTurnstileResetSignal((n) => n + 1);
      if (error instanceof ApiError) {
        toast.error(error.message);
        if (error.code === "GOOGLE_ACCOUNT_ONLY") {
          setOtpEmail(data.email);
          setMode("otp");
          setOtpStep("email");
        }
      } else {
        toast.error("An unexpected error occurred");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const normalizedEmail = otpEmail.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (secondsLeft > 0 || isSubmitting) return;
    if (isTurnstileEnabled && !turnstileToken) {
      toast.error("Please complete the verification check");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.requestOtp(
        normalizedEmail,
        turnstileToken ?? undefined
      );
      const cooldown = res.cooldownSeconds || 120;
      setResendUntilMs(Date.now() + cooldown * 1000);
      setOtpStep("code");
      setOtpCode("");
      setTurnstileResetSignal((n) => n + 1);
      toast.success("Verification code sent", {
        description: `Check ${normalizedEmail} for your 6-digit code.`,
      });
    } catch (error) {
      setTurnstileResetSignal((n) => n + 1);
      if (error instanceof ApiError) {
        toast.error(error.message);
        if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
          setResendUntilMs(Date.now() + error.retryAfterSeconds * 1000);
          setOtpStep("code");
        }
      } else {
        toast.error("Failed to send verification code");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = otpEmail.trim().toLowerCase();
    const cleanedCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanedCode)) {
      toast.error("Please enter the 6-digit code");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authApi.verifyOtp({
        email: normalizedEmail,
        code: cleanedCode,
      });
      setUser(response.user);
      toast.success("Logged in", {
        description: response.user.email,
      });
      router.replace(getPostAuthPath(response.user));
    } catch (error) {
      if (error instanceof ApiError) {
        toast.error(error.message);
      } else {
        toast.error("Failed to verify code");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = (nextMode: LoginMode) => {
    if (nextMode === "otp" && !otpEmail.trim()) {
      const typedEmail = getValues("email");
      if (typedEmail) setOtpEmail(typedEmail);
    }
    setTurnstileResetSignal((n) => n + 1);
    setMode(nextMode);
  };

  if (isLoading) {
    return (
      <div className="flex h-48 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--text-3)]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-6">
      {/* Header */}
      <div className="mb-5 flex flex-col items-center text-center">
        <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)]">
          <Layers className="h-4 w-4 text-[var(--text-3)]" strokeWidth={1.5} />
        </div>
        <h1 className="text-[14px] font-medium text-[var(--text)]">
          Log in to SprintSync
        </h1>
        <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
          {mode === "password"
            ? "Sign in with Google, password, or Email OTP"
            : "Receive a 6-digit verification code in your inbox"}
        </p>
      </div>

      {/* Google OAuth */}
      <GoogleAuthButton returnTo="/login" disabled={isSubmitting} />

      {/* Login Mode Toggle */}
      <div className="mb-4 grid grid-cols-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-0.5">
        <button
          type="button"
          onClick={() => switchMode("password")}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-[calc(var(--radius)-2px)] text-[12px] font-medium transition-colors cursor-pointer ${
            mode === "password"
              ? "bg-[var(--bg-elev)] text-[var(--text)] shadow-sm"
              : "text-[var(--text-3)] hover:text-[var(--text-2)]"
          }`}
        >
          <KeyRound className="h-3 w-3" strokeWidth={1.6} />
          <span>Password</span>
        </button>
        <button
          type="button"
          onClick={() => switchMode("otp")}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-[calc(var(--radius)-2px)] text-[12px] font-medium transition-colors cursor-pointer ${
            mode === "otp"
              ? "bg-[var(--bg-elev)] text-[var(--text)] shadow-sm"
              : "text-[var(--text-3)] hover:text-[var(--text-2)]"
          }`}
        >
          <Mail className="h-3 w-3" strokeWidth={1.6} />
          <span>Email OTP</span>
        </button>
      </div>

      {mode === "password" ? (
        /* Password Form */
        <form onSubmit={handleSubmit(onPasswordSubmit)} className="space-y-3.5">
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              Email
            </label>
            <input
              {...register("email")}
              type="email"
              placeholder="name@company.com"
              disabled={isSubmitting}
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
            {errors.email && (
              <p className="mt-1 text-[12px] text-[var(--danger)]">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[12px] font-medium text-[var(--text-3)]">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-[12px] text-[var(--text-4)] hover:text-[var(--text-3)] transition-colors duration-100 ease-out"
              >
                Forgot password?
              </Link>
            </div>
            <input
              {...register("password")}
              type="password"
              placeholder="••••••••"
              disabled={isSubmitting}
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
            {errors.password && (
              <p className="mt-1 text-[12px] text-[var(--danger)]">
                {errors.password.message}
              </p>
            )}
          </div>

          <TurnstileWidget
            resetSignal={turnstileResetSignal}
            onTokenChange={setTurnstileToken}
          />

          <button
            type="submit"
            disabled={isSubmitting || (isTurnstileEnabled && !turnstileToken)}
            className="mt-1 flex h-8 w-full items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text)]" strokeWidth={1.5} />
            ) : (
              "Continue"
            )}
          </button>
        </form>
      ) : otpStep === "email" ? (
        /* Step 1: Request Email OTP */
        <form onSubmit={handleRequestOtp} className="space-y-3.5">
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              Account email
            </label>
            <input
              type="email"
              value={otpEmail}
              onChange={(e) => setOtpEmail(e.target.value)}
              placeholder="name@company.com"
              disabled={isSubmitting}
              autoFocus
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
            <p className="mt-1.5 text-[11.5px] text-[var(--text-4)]">
              Works for accounts created with Google or Email &amp; Password.
            </p>
          </div>

          <TurnstileWidget
            resetSignal={turnstileResetSignal}
            onTokenChange={setTurnstileToken}
          />

          <button
            type="submit"
            disabled={
              isSubmitting ||
              secondsLeft > 0 ||
              (isTurnstileEnabled && !turnstileToken)
            }
            className="mt-1 flex h-8 w-full items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text)]" strokeWidth={1.5} />
            ) : secondsLeft > 0 ? (
              `Wait ${formatCountdown(secondsLeft)}`
            ) : (
              "Send login code"
            )}
          </button>
        </form>
      ) : (
        /* Step 2: Verify 6-digit OTP + 2-Minute Resend Timer */
        <form onSubmit={handleVerifyOtp} className="space-y-3.5">
          <div className="flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px]">
            <span className="truncate text-[var(--text-2)]">{otpEmail}</span>
            <button
              type="button"
              onClick={() => {
                setOtpStep("email");
                setOtpCode("");
              }}
              className="shrink-0 pl-2 text-[var(--accent)] hover:underline cursor-pointer"
            >
              Change
            </button>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              6-digit verification code
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              disabled={isSubmitting}
              className="h-9 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 text-center font-mono text-[16px] tracking-[0.35em] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting || otpCode.length !== 6}
            className="mt-1 flex h-8 w-full items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text)]" strokeWidth={1.5} />
            ) : (
              "Verify & sign in"
            )}
          </button>

          <div className="space-y-2.5 pt-1">
            {secondsLeft === 0 && isTurnstileEnabled && (
              <TurnstileWidget
                resetSignal={turnstileResetSignal}
                onTokenChange={setTurnstileToken}
              />
            )}
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[var(--text-4)]">
                {secondsLeft > 0
                  ? `Resend available in ${formatCountdown(secondsLeft)}`
                  : "Didn't receive the code?"}
              </span>
              <button
                type="button"
                disabled={
                  secondsLeft > 0 ||
                  isSubmitting ||
                  (isTurnstileEnabled && !turnstileToken)
                }
                onClick={() => void handleRequestOtp()}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-2)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCw className="h-3 w-3" strokeWidth={1.6} />
                <span>Resend OTP</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Footer Link */}
      <div className="mt-5 text-center text-[12px] text-[var(--text-4)]">
        Don&apos;t have an account?{" "}
        <Link
          href="/register"
          className="text-[var(--text-3)] hover:text-[var(--text)] transition-colors duration-100 ease-out"
        >
          Sign up
        </Link>
      </div>
    </div>
  );
}
