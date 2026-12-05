"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { SystemRole } from "@prisma/client";
import {
  Briefcase,
  Building2,
  ClipboardCheck,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { LOGIN_UNIQUE_ROLES } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const ROLE_ICON: Record<
  SystemRole,
  React.ComponentType<{ className?: string }>
> = {
  ACADEMIC_HEAD: ShieldCheck,
  DIRECTOR: Building2,
  HOD: Briefcase,
  ACADEMIC_COORDINATOR: ClipboardCheck,
  FACULTY: GraduationCap,
  FACILITY_MANAGER: Wrench,
  SST_MEMBER: UserCheck,
};

const DEMO_MODE_ENV = process.env.NEXT_PUBLIC_DEMO_MODE?.trim().toLowerCase();
const DEMO_ENABLED =
  process.env.NODE_ENV !== "production"
    ? DEMO_MODE_ENV !== "false"
    : DEMO_MODE_ENV === "true";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get("redirect");
  const redirectTarget =
    rawRedirect && rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : "/";

  const [email, setEmail] = useState("academic.head@pwioi.edu");
  const [password, setPassword] = useState("Password123!");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Invalid email or password");
        return;
      }

      router.push(redirectTarget);
      router.refresh();
    } catch {
      setError("Network error while signing in");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoSignIn(targetEmail: string) {
    setError(null);
    setDemoLoadingEmail(targetEmail);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Demo sign-in failed");
        return;
      }
      router.push(redirectTarget);
      router.refresh();
    } catch {
      setError("Network error during demo sign-in");
    } finally {
      setDemoLoadingEmail(null);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F9FC] px-4 py-10">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <BrandLogo markOnly size="lg" />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Kam<span className="text-[#0F766E]">Kaz</span>
          </h1>
          <p className="text-sm text-slate-500">
            PW-IOI Workforce Capacity &amp; Smart Task Allocation
          </p>
        </div>

        <Card className="border-slate-200/90 shadow-sm bg-white">
          <CardHeader className="space-y-1">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Sign in to your workspace
              </CardTitle>
              <Badge
                variant="outline"
                className="text-[11px] bg-[#F0FDFA] text-[#0F766E] border-teal-200 font-semibold"
              >
                PW-IOI RBAC
              </Badge>
            </div>
            <CardDescription className="text-xs text-slate-500">
              Use your PW-IOI credentials (default seeded password:{" "}
              <code className="font-mono text-slate-700 bg-slate-100 px-1 py-0.5 rounded">
                Password123!
              </code>
              )
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="email"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="email"
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@pwioi.edu"
                      className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="password"
                      name="password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading || demoLoadingEmail !== null}
                className="w-full bg-[#0F766E] hover:bg-[#115E59] text-white font-medium h-9"
              >
                {loading ? "Signing in..." : "Sign In"}
              </Button>
            </form>

            {DEMO_ENABLED && (
              <>
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                    <span className="bg-white px-2 text-slate-400 font-semibold flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      One-Click Role Sign-In (8 PW-IOI Roles)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {LOGIN_UNIQUE_ROLES.map((demo) => {
                    const Icon = ROLE_ICON[demo.role];
                    const isBusy = demoLoadingEmail === demo.email;
                    return (
                      <button
                        key={demo.key}
                        type="button"
                        data-testid={`demo-signin-${demo.key}`}
                        disabled={loading || demoLoadingEmail !== null}
                        onClick={() => handleDemoSignIn(demo.email)}
                        className="flex flex-col items-start gap-1 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-left hover:border-[#0F766E]/50 hover:bg-[#F0FDFA] active:scale-[0.99] transition-all duration-150 disabled:opacity-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <Icon className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                          {isBusy ? "Signing in..." : demo.label}
                        </div>
                        <span className="text-[11px] text-slate-500 leading-tight">
                          {demo.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
