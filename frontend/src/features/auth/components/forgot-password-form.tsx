"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { authApi } from "@/features/auth/api/auth-api";
import { ApiError } from "@/lib/api-client";
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/features/auth/components/turnstile-widget";
import { ArrowLeft, KeyRound, Loader2, RotateCw } from "lucide-react";

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [resendUntilMs, setResendUntilMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  // Support pre-filling ?email=...&code=... from password reset email link
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramEmail = params.get("email");
    const paramCode = params.get("code");
    if (paramEmail) setEmail(paramEmail.trim().toLowerCase());
    if (paramCode && /^\d{6}$/.test(paramCode.trim())) {
      setCode(paramCode.trim());
      if (paramEmail) setStep("reset");
    }
  }, []);

  // Drift-free 2-minute resend timer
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

  const handleRequestReset = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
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
      const res = await authApi.forgotPassword(
        normalizedEmail,
        turnstileToken ?? undefined
      );
      const cooldown = res.cooldownSeconds || 120;
      setResendUntilMs(Date.now() + cooldown * 1000);
      setStep("reset");
      setTurnstileResetSignal((n) => n + 1);
      toast.success("Reset code sent", {
        description: `Check ${normalizedEmail} for your 6-digit reset code.`,
      });
    } catch (error) {
      setTurnstileResetSignal((n) => n + 1);
      if (error instanceof ApiError) {
        toast.error(error.message);
        if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
          setResendUntilMs(Date.now() + error.retryAfterSeconds * 1000);
          setStep("reset");
        }
      } else {
        toast.error("Failed to send password reset code");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    const cleanedCode = code.trim();

    if (!/^\d{6}$/.test(cleanedCode)) {
      toast.error("Please enter the 6-digit verification code");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    setIsSubmitting(true);
    try {
      await authApi.resetPassword({
        email: normalizedEmail,
        code: cleanedCode,
        newPassword,
      });
      toast.success("Password updated", {
        description: "You can now log in with your new password.",
      });
      router.replace("/login");
    } catch (error) {
      if (error instanceof ApiError) {
        toast.error(error.message);
      } else {
        toast.error("Failed to reset password");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-6">
      <div className="mb-5 flex flex-col items-center text-center">
        <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)]">
          <KeyRound className="h-4 w-4 text-[var(--text-3)]" strokeWidth={1.5} />
        </div>
        <h1 className="text-[14px] font-medium text-[var(--text)]">
          Reset your password
        </h1>
        <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
          {step === "email"
            ? "Enter your email to receive a 6-digit reset code"
            : "Enter the code sent to your inbox and pick a new password"}
        </p>
      </div>

      {step === "email" ? (
        <form onSubmit={handleRequestReset} className="space-y-3.5">
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              Account email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              disabled={isSubmitting}
              autoFocus
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
            <p className="mt-1.5 text-[11.5px] text-[var(--text-4)]">
              Also lets Google-registered users set a password for email login.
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
              "Send reset code"
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword} className="space-y-3.5">
          <div className="flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px]">
            <span className="truncate text-[var(--text-2)]">{email}</span>
            <button
              type="button"
              onClick={() => setStep("email")}
              className="shrink-0 pl-2 text-[var(--accent)] hover:underline cursor-pointer"
            >
              Change
            </button>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              6-digit reset code
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              disabled={isSubmitting}
              className="h-9 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 text-center font-mono text-[16px] tracking-[0.35em] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              New password (min 8 characters)
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
              disabled={isSubmitting}
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--text-3)] mb-1">
              Confirm new password
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              disabled={isSubmitting}
              className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors duration-100 ease-out disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting || code.length !== 6}
            className="mt-1 flex h-8 w-full items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text)]" strokeWidth={1.5} />
            ) : (
              "Reset password"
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
                onClick={() => void handleRequestReset()}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-2)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCw className="h-3 w-3" strokeWidth={1.6} />
                <span>Resend code</span>
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="mt-5 flex justify-center">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-3)] hover:text-[var(--text)] transition-colors duration-100 ease-out"
        >
          <ArrowLeft className="h-3 w-3" strokeWidth={1.5} />
          <span>Back to log in</span>
        </Link>
      </div>
    </div>
  );
}
