
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePage() {
  const router = useRouter();
  const supabase = createClient();

  const [userEmail, setUserEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [initial, setInitial] = useState("A");

  const [loading, setLoading] = useState(true);
  const [savingName, setSavingName] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Get logged-in user
  useEffect(() => {
    const getUser = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.replace("/login");
        return;
      }

      const metadataName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        "";

      const email = user.email || "";

      setUserEmail(email);
      setFullName(metadataName);

      const displayName = metadataName || email.split("@")[0] || "A";
      setInitial(displayName.charAt(0).toUpperCase());

      setLoading(false);
    };

    getUser();
  }, [router, supabase]);

  // Logout
  const handleLogout = async () => {
    setError("");
    setMessage("");

    const { error } = await supabase.auth.signOut();

    if (error) {
      setError(error.message);
      return;
    }

    router.replace("/login");
  };

  // Save profile name
  const handleSaveProfile = async () => {
    setError("");
    setMessage("");

    const trimmedName = fullName.trim();

    if (!trimmedName) {
      setError("Full name cannot be empty.");
      return;
    }

    setSavingName(true);

    const { error } = await supabase.auth.updateUser({
      data: {
        full_name: trimmedName,
        name: trimmedName,
      },
    });

    setSavingName(false);

    if (error) {
      setError(error.message);
      return;
    }

    setInitial(trimmedName.charAt(0).toUpperCase());
    setMessage("Profile updated successfully.");
  };

  // Change password
  const handleChangePassword = async () => {
    setError("");
    setMessage("");

    if (!oldPassword || !newPassword || !confirmPassword) {
      setError("Please fill in all password fields.");
      return;
    }

    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New password and confirm password do not match.");
      return;
    }

    if (oldPassword === newPassword) {
      setError("New password must be different from the old password.");
      return;
    }

    setChangingPassword(true);

    try {
      // Get current logged-in user
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user || !user.email) {
        setError("User session not found. Please login again.");
        return;
      }

      // Verify old password
      const { error: signInError } =
        await supabase.auth.signInWithPassword({
          email: user.email,
          password: oldPassword,
        });

      if (signInError) {
        setError("Old password is incorrect.");
        return;
      }

      // Update password in Supabase Auth
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setError(updateError.message);
        return;
      }

      // Clear fields
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setMessage("Password changed successfully.");
    } catch (err) {
      setError("Something went wrong. Please try again.");
    } finally {
      setChangingPassword(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black text-white">
        <div className="text-gray-400">Loading profile...</div>
      </div>
    );
  }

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
            <img
              src="/logo.png"
              alt="PakCut Logo"
              className="h-8 w-auto"
            />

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
                    d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                  />
                </svg>

                <span className="text-sm font-medium">
                  Dashboard
                </span>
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

                <span className="text-sm font-medium">
                  Recent Projects
                </span>
              </Link>

            </nav>
          </div>
        </div>

        <div>

          {/* Support */}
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

              <span className="text-sm font-medium">
                Contact support
              </span>
            </a>
          </div>

          {/* User Profile */}
          <div className="p-4 border-t border-neutral-900">
            <div className="flex items-center gap-3 px-3 py-3 bg-neutral-900 text-white rounded-lg border border-neutral-800">

              <div className="w-8 h-8 rounded-md bg-neutral-800 flex items-center justify-center text-sm font-bold text-green-500">
                {initial}
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-green-500 truncate">
                  {fullName || userEmail.split("@")[0]}
                </p>
              </div>

            </div>
          </div>

        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-y-auto bg-black relative">

        <div className="p-8 md:p-12 max-w-4xl mx-auto w-full space-y-8 mt-4 relative z-10">

          {/* Header */}
          <div className="flex justify-between items-end border-b border-neutral-900 pb-8">

            <div>
              <h1 className="text-3xl font-bold text-white mb-2">
                My Profile
              </h1>

              <p className="text-gray-400 text-sm">
                Manage your personal information and security settings.
              </p>
            </div>

            <button
              onClick={handleLogout}
              className="bg-red-500/10 border border-red-500/50 text-red-500 hover:bg-red-500 hover:text-white px-5 py-2 rounded-lg font-medium transition-colors flex items-center gap-2"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                />
              </svg>

              Logout
            </button>

          </div>

          {/* Profile Card */}
          <div className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8">

            <div className="space-y-8">

              {/* Profile Picture */}
              <div className="flex items-center gap-6">

                <div className="w-20 h-20 rounded-full bg-neutral-800 flex items-center justify-center text-3xl font-bold text-green-500 border border-neutral-700">
                  {initial}
                </div>

                <div>
                  <h3 className="text-lg font-medium text-white mb-1">
                    Profile Picture
                  </h3>

                  <p className="text-sm text-gray-400 mb-3">
                    PNG, JPG up to 5MB
                  </p>

                  <label className="cursor-pointer text-sm bg-neutral-900 border border-neutral-700 px-4 py-2 rounded-lg hover:border-green-500 transition-colors">
                    Upload new

                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                    />
                  </label>
                </div>

              </div>

              <hr className="border-neutral-900" />

              {/* Personal Information */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Full Name
                  </label>

                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Email Address
                  </label>

                  <input
                    type="email"
                    value={userEmail}
                    readOnly
                    className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-gray-500 cursor-not-allowed"
                  />
                </div>

              </div>

              {/* Messages */}
              {error && (
                <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}

              {message && (
                <div className="bg-green-500/10 border border-green-500/30 text-green-400 px-4 py-3 rounded-lg text-sm">
                  {message}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  disabled={savingName}
                  className="bg-green-500 text-black font-bold px-8 py-3 rounded-lg hover:bg-green-400 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingName ? "Saving..." : "Save Changes"}
                </button>
              </div>

              <hr className="border-neutral-900" />

              {/* Change Password */}
              <div>

                <h3 className="text-lg font-medium text-white mb-4">
                  Change Password
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Old Password
                    </label>

                    <input
                      type="password"
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      placeholder="Enter old password"
                      className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      New Password
                    </label>

                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Confirm Password
                    </label>

                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                    />
                  </div>

                </div>

              </div>

              <div>
                <button
                  type="button"
                  onClick={handleChangePassword}
                  disabled={changingPassword}
                  className="bg-green-500 text-black font-bold px-8 py-3 rounded-lg hover:bg-green-400 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {changingPassword
                    ? "Changing Password..."
                    : "Change Password"}
                </button>
              </div>

            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
