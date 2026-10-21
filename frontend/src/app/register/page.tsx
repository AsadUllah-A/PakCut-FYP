"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function RegisterPage() {
  const supabase = createClient();
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    // Frontend password validation
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|<>?,./`~]).{8,}$/;

    if (!passwordRegex.test(password)) {
      setError(
        "Password must include at least 1 lowercase, 1 uppercase, 1 number, and 1 special character."
      );
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      if (error.message.toLowerCase().includes("password")) {
        setError(
          "Password must include at least 1 lowercase, 1 uppercase, 1 number, and 1 special character."
        );
      } else {
        setError(error.message);
      }
      setLoading(false);
      return;
    }

    setLoading(false);
    router.push("/login");
  };

  const handleGoogleRegister = async () => {
    setGoogleLoading(true);
    setError("");

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) {
      setError(error.message);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden">
      {/* Background Glow Overlay */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[1000px] h-[600px] bg-green-500/10 blur-[180px] rounded-full pointer-events-none" />

      {/* Main Container Card */}
      <div className="w-full max-w-5xl bg-neutral-900/90 border border-neutral-800 rounded-3xl shadow-2xl backdrop-blur-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 relative z-10">
        
        {/* LEFT PANEL: Branding & Features Highlights */}
        <div className="lg:col-span-6 bg-gradient-to-br from-green-950/40 via-neutral-900 to-black p-8 lg:p-10 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-neutral-800/80">
          <div>
            {/* Logo Header */}
            <div className="flex items-center gap-3 mb-8">
              <img
                src="/logo.png"
                alt="PakCut Logo"
                className="h-10 w-auto object-contain"
              />
              <span className="text-2xl font-black tracking-tight text-white">
                Pak<span className="text-green-500">Cut</span>
              </span>
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-green-500/10 border border-green-500/20 text-green-400 text-xs font-semibold mb-6">
              <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
              Join PakCut Studio
            </div>

            <h1 className="text-3xl lg:text-4xl font-extrabold text-white tracking-tight leading-tight mb-4">
              Start Editing with <br />
              <span className="text-green-500">Next-Gen AI Tools</span>
            </h1>

            <p className="text-neutral-400 text-sm leading-relaxed mb-8">
              Create an account today to access intelligent video editing workflows, instant rendering, and secure project management.
            </p>

            {/* Bullet Points */}
            <div className="space-y-3">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-neutral-900/60 border border-neutral-800">
                <span className="p-1.5 rounded-lg bg-green-500/10 text-green-500">
                  ✓
                </span>
                <div>
                  <h4 className="text-sm font-bold text-white">AI Timeline Generation</h4>
                  <p className="text-xs text-neutral-400">Automate tedious video cuts instantly.</p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-neutral-900/60 border border-neutral-800">
                <span className="p-1.5 rounded-lg bg-green-500/10 text-green-500">
                  ✓
                </span>
                <div>
                  <h4 className="text-sm font-bold text-white">Cloud Project Sync</h4>
                  <p className="text-xs text-neutral-400">Access your edits anywhere, anytime.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT PANEL: Register Form */}
        <div className="lg:col-span-6 p-8 lg:p-10 bg-neutral-950/60 flex flex-col justify-center">
          <div className="max-w-sm mx-auto w-full">
            <div className="mb-6">
              <span className="text-xs font-semibold uppercase tracking-wider text-green-500">Get Started</span>
              <h2 className="text-2xl font-bold text-white mt-1">Create your account</h2>
              <p className="text-xs text-neutral-400 mt-1">
                Enter your details to create your PakCut account
              </p>
            </div>

            <form className="space-y-4" onSubmit={handleRegister}>
              <div>
                <label htmlFor="name" className="block text-xs font-semibold uppercase tracking-wider text-neutral-300 mb-1.5">
                  Full Name
                </label>
                <input
                  id="name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-white text-sm placeholder-neutral-500 focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition"
                  placeholder="Enter your full name"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider text-neutral-300 mb-1.5">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-white text-sm placeholder-neutral-500 focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition"
                  placeholder="Enter your email"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-neutral-300 mb-1.5">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-white text-sm placeholder-neutral-500 focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition"
                  placeholder="Create a strong password"
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs leading-relaxed">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-green-500 hover:bg-green-400 text-black font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-green-500/20"
              >
                {loading ? "Creating Account..." : "Register Account →"}
              </button>
            </form>

            <div className="my-5 relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-neutral-800" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-neutral-950 px-3 text-neutral-500">Or signup with</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleRegister}
              disabled={googleLoading}
              className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl border border-neutral-800 bg-neutral-900 hover:bg-neutral-800/80 text-white text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74-2.21-8.09z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              {googleLoading ? "Connecting..." : "Google"}
            </button>

            <p className="mt-6 text-center text-xs text-neutral-400">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-green-500 hover:text-green-400 transition"
              >
                Login
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}