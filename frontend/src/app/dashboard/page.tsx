
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function DashboardPage() {
  const router = useRouter();
  const supabase = createClient();

  const [email, setEmail] = useState("");

  useEffect(() => {
    const getUser = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      setEmail(user.email || "");
    };

    getUser();
  }, [router, supabase]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-white">
          Welcome to <span className="text-green-500">PakCut</span>
        </h1>

        <p className="mt-4 text-gray-400">
          Login successful!
        </p>

        <p className="mt-2 text-gray-300">
          {email}
        </p>

        <button
          onClick={handleLogout}
          className="mt-8 px-6 py-3 rounded-lg bg-green-500 text-black font-bold hover:bg-green-400 transition"
        >
          Logout
        </button>
      </div>
    </div>
  );
}
'''hi'''