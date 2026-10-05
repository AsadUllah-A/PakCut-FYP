
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";

function getUserName(user: User) {
  const metadata = user.user_metadata;

  return (
    metadata?.full_name ||
    metadata?.name ||
    user.email?.split("@")[0] ||
    "User"
  );
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    let mounted = true;

    const loadUser = async () => {
      const { data, error } = await supabase.auth.getUser();

      if (!mounted) return;

      if (error || !data.user) {
        router.replace("/login");
        return;
      }

      setUser(data.user);
      setLoading(false);
    };

    loadUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;

      if (event === "SIGNED_OUT" || !session?.user) {
        router.replace("/login");
        return;
      }

      setUser(session.user);
      setAvatarError(false);
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [router, supabase]);

  if (loading || !user) {
    return null;
  }

  const userName = getUserName(user);
  const avatarUrl =
    user.user_metadata?.avatar_url ||
    user.user_metadata?.picture ||
    null;

  return (
    <div className="fixed inset-0 z-50 flex h-screen bg-black text-white font-sans overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 border-r border-neutral-900 bg-black hidden md:flex flex-col justify-between">
        <div>
          {/* Logo */}
          <a
            href="/dashboard"
            className="p-6 flex items-center gap-2 text-2xl font-bold tracking-tighter border-b border-neutral-900 hover:opacity-80 transition-opacity"
          >
            <img src="/logo.png" alt="PakCut Logo" className="h-8 w-auto" />
            <span>
              Pak<span className="text-green-500">Cut</span>
            </span>
          </a>

          {/* Workspace Navigation */}
          <div className="px-4 py-8">
            <p className="text-xs font-semibold text-gray-500 tracking-widest mb-4 px-2">
              WORKSPACE
            </p>

            <nav className="space-y-1">
              <Link
                href="/dashboard"
                className="flex items-center gap-3 px-3 py-2.5 bg-neutral-900 text-white rounded-lg border border-neutral-800 transition-colors"
              >
                <svg
                  className="w-5 h-5 text-green-500"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                  />
                </svg>
                <span className="text-sm font-medium">Dashboard</span>
              </Link>

              <Link
                href="/recent-projects"
                className="flex items-center gap-3 px-3 py-2.5 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg transition-colors"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span className="text-sm font-medium">Recent Projects</span>
              </Link>
            </nav>
          </div>
        </div>

        <div>
          {/* Support Navigation */}
          <div className="px-4 py-4">
            <p className="text-xs font-semibold text-gray-500 tracking-widest mb-3 px-2">
              SUPPORT
            </p>

            <a
              href="mailto:support.pakcut@gmail.com"
              className="flex items-center gap-3 px-3 py-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg transition-colors"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                />
              </svg>
              <span className="text-sm font-medium">Contact support</span>
            </a>
          </div>

          {/* User Profile */}
          <div className="p-4 border-t border-neutral-900">
            <Link
              href="/profile"
              className="flex items-center gap-3 px-3 py-3 bg-neutral-950 rounded-lg border border-neutral-900 cursor-pointer hover:border-green-500/50 transition-colors group"
            >
              <div className="w-8 h-8 rounded-md bg-neutral-800 flex items-center justify-center text-sm font-bold text-white group-hover:text-green-500 transition-colors overflow-hidden shrink-0">
                {avatarUrl && !avatarError ? (
                  <img
                    src={avatarUrl}
                    alt={`${userName}'s profile`}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  getInitials(userName)
                )}
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-green-500 truncate group-hover:text-green-400 transition-colors">
                  {userName}
                </p>
              </div>

              <svg
                className="w-4 h-4 text-gray-500 group-hover:text-green-500 transition-colors"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </Link>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col overflow-y-auto bg-black relative">
        <div className="p-8 md:p-12 max-w-5xl mx-auto w-full space-y-8 mt-4 relative z-10">
          {/* Welcome Box */}
          <div className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8 relative overflow-hidden shadow-sm">
            <div className="absolute top-0 right-0 w-64 h-64 bg-green-500/10 blur-[100px] rounded-full pointer-events-none"></div>

            <div className="relative z-10">
              <h1 className="text-3xl font-bold text-white mb-2">
                Welcome back,{" "}
                <span className="text-green-500">{userName}</span>
              </h1>

              <p className="text-gray-400 text-sm md:text-base">
                Upload a video to generate Roman Urdu captions, apply
                AI-assisted editing, refine the styling, and export.
              </p>
            </div>
          </div>

          {/* Create a new project / Upload Box */}
          <div className="border border-neutral-900 bg-neutral-950 rounded-2xl p-8">
            <h2 className="text-xl font-bold text-white mb-2">
              Create a new project
            </h2>

            <p className="text-gray-400 text-sm mb-6">
              Upload your video to start generating and styling subtitles.
            </p>

            <div className="border border-dashed border-neutral-700 rounded-2xl p-16 flex flex-col items-center justify-center bg-neutral-900/30 hover:bg-neutral-900/80 hover:border-green-500/50 transition-all duration-300 cursor-pointer group">
              <div className="mb-4 text-gray-500 group-hover:text-green-500 group-hover:scale-110 transition-all duration-300">
                <svg
                  className="w-12 h-12"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2zm0 2v12h16V6H4zm2 2h3v2H6V8zm0 4h3v2H6v-2zm0 4h3v2H6v-2zm5-8h7v2h-7V8zm0 4h7v2h-7v-2zm0 4h7v2h-7v-2z" />
                </svg>
              </div>

              <h3 className="text-xl font-semibold text-white mb-1">
                Drop your video here
              </h3>

              <p className="text-gray-400 text-sm mb-4">
                or click to browse
              </p>

              <p className="text-gray-500 text-xs">
                Supports MP4, WebM, MKV, MOV
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}