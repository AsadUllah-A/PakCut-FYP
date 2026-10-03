"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function ProfilePage() {
  const router = useRouter();

  const handleLogout = () => {
    router.push("/");
  };

  return (
    <div className="fixed inset-0 z-50 flex h-screen bg-black text-white font-sans overflow-hidden">
      
      {/* Sidebar */}
      <aside className="w-64 border-r border-neutral-900 bg-black hidden md:flex flex-col justify-between">
         <div>
            {/* Logo - Updated to <a> tag for forced refresh on dashboard */}
            <a href="/dashboard" className="p-6 flex items-center gap-2 text-2xl font-bold tracking-tighter border-b border-neutral-900 hover:opacity-80 transition-opacity">
              <img src="/logo.png" alt="PakCut Logo" className="h-8 w-auto" />
              <span>Pak<span className="text-green-500">Cut</span></span>
            </a>

            {/* Workspace Navigation */}
            <div className="px-4 py-8">
              <p className="text-xs font-semibold text-gray-500 tracking-widest mb-4 px-2">WORKSPACE</p>
              <nav className="space-y-1">
                <Link href="/dashboard" className="flex items-center gap-3 px-3 py-2.5 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                  <span className="text-sm font-medium">Dashboard</span>
                </Link>
                <Link href="/recent-projects" className="flex items-center gap-3 px-3 py-2.5 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="text-sm font-medium">Recent Projects</span>
                </Link>
              </nav>
            </div>
         </div>

         <div>
            {/* Support Navigation - Direct to Email */}
            <div className="px-4 py-4">
              <p className="text-xs font-semibold text-gray-500 tracking-widest mb-3 px-2">SUPPORT</p>
              <a href="mailto:support.pakcut@gmail.com" className="flex items-center gap-3 px-3 py-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                <span className="text-sm font-medium">Contact support</span>
              </a>
            </div>

            {/* User Profile - Active State */}
            <div className="p-4 border-t border-neutral-900">
              <div className="flex items-center gap-3 px-3 py-3 bg-neutral-900 text-white rounded-lg border border-neutral-800">
                <div className="w-8 h-8 rounded-md bg-neutral-800 flex items-center justify-center text-sm font-bold text-green-500">
                  A
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-green-500 truncate">ASAD ULLAH</p>
                </div>
              </div>
            </div>
         </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col overflow-y-auto bg-black relative">
         <div className="p-8 md:p-12 max-w-4xl mx-auto w-full space-y-8 mt-4 relative z-10">
            
            <div className="flex justify-between items-end border-b border-neutral-900 pb-8">
              <div>
                <h1 className="text-3xl font-bold text-white mb-2">My Profile</h1>
                <p className="text-gray-400 text-sm">Manage your personal information and security settings.</p>
              </div>
              
              <button 
                onClick={handleLogout}
                className="bg-red-500/10 border border-red-500/50 text-red-500 hover:bg-red-500 hover:text-white px-5 py-2 rounded-lg font-medium transition-colors flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
                Logout
              </button>
            </div>

            <div className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8">
              <form className="space-y-8" onSubmit={(e) => e.preventDefault()}>
                
                {/* Profile Picture */}
                <div className="flex items-center gap-6">
                  <div className="w-20 h-20 rounded-full bg-neutral-800 flex items-center justify-center text-3xl font-bold text-green-500 border border-neutral-700">
                    A
                  </div>
                  <div>
                    <h3 className="text-lg font-medium text-white mb-1">Profile Picture</h3>
                    <p className="text-sm text-gray-400 mb-3">PNG, JPG up to 5MB</p>
                    <label className="cursor-pointer text-sm bg-neutral-900 border border-neutral-700 px-4 py-2 rounded-lg hover:border-green-500 transition-colors">
                      Upload new
                      <input type="file" className="hidden" accept="image/*" />
                    </label>
                  </div>
                </div>

                <hr className="border-neutral-900" />

                {/* Personal Info */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">Full Name</label>
                    <input 
                      type="text" 
                      defaultValue="ASAD ULLAH"
                      className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">Email Address</label>
                    <input 
                      type="email" 
                      defaultValue="asad@gmail.com"
                      readOnly
                      className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-gray-500 cursor-not-allowed"
                    />
                  </div>
                </div>

                <hr className="border-neutral-900" />

                {/* Change Password */}
                <div>
                  <h3 className="text-lg font-medium text-white mb-4">Change Password</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                      <label className="block text-sm font-medium text-gray-300 mb-2">Old Password</label>
                      <input 
                        type="password" 
                        placeholder="Enter old password"
                        className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-300 mb-2">New Password</label>
                      <input 
                        type="password" 
                        placeholder="Enter new password"
                        className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-300 mb-2">Confirm Password</label>
                      <input 
                        type="password" 
                        placeholder="Confirm new password"
                        className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <button type="button" className="bg-green-500 text-black font-bold px-8 py-3 rounded-lg hover:bg-green-400 transition">
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
            
         </div>
      </main>
    </div>
  );
}
