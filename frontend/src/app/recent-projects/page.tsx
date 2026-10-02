"use client";
import Link from "next/link";
import { useState } from "react";

export default function RecentProjectsPage() {
  const [filter, setFilter] = useState("All");
  const [openDropdownId, setOpenDropdownId] = useState<number | null>(null);

  const projects = [
    { id: 1, name: "Vlog_Islamabad.mp4", category: "Caption Video", date: "Oct 2, 2026", duration: "12:05" },
    { id: 2, name: "Podcast_Ep12.mp4", category: "AI Edited Video", date: "Sep 28, 2026", duration: "45:30" },
    { id: 3, name: "Shorts_Tech.mp4", category: "Caption Video", date: "Sep 25, 2026", duration: "00:58" },
    { id: 4, name: "Gaming_Stream.mp4", category: "AI Edited Video", date: "Sep 20, 2026", duration: "1:15:00" },
  ];

  const filteredProjects = filter === "All" ? projects : projects.filter(p => p.category === filter);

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
                {/* Active Link */}
                <Link href="/recent-projects" className="flex items-center gap-3 px-3 py-2.5 bg-neutral-900 text-white rounded-lg border border-neutral-800 transition-colors">
                  <svg className="w-5 h-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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

            {/* User Profile */}
            <div className="p-4 border-t border-neutral-900">
              <Link href="/profile" className="flex items-center gap-3 px-3 py-3 bg-neutral-950 rounded-lg border border-neutral-900 cursor-pointer hover:border-green-500/50 transition-colors group">
                <div className="w-8 h-8 rounded-md bg-neutral-800 flex items-center justify-center text-sm font-bold text-white group-hover:text-green-500 transition-colors">
                  A
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-green-500 truncate group-hover:text-green-400 transition-colors">ASAD ULLAH</p>
                </div>
                <svg className="w-4 h-4 text-gray-500 group-hover:text-green-500 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7-7" />
                </svg>
              </Link>
            </div>
         </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col overflow-y-auto bg-black relative">
         <div className="p-8 md:p-12 max-w-6xl mx-auto w-full space-y-8 mt-4 relative z-10">
            
            {/* Header with Dropdown */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-900 pb-8">
              <div>
                <h1 className="text-3xl font-bold text-white mb-2">Recent Projects</h1>
                <p className="text-gray-400 text-sm">View and manage your past video editing projects.</p>
              </div>
              
              <div className="flex items-center gap-3">
                 <label className="text-sm text-gray-400 font-medium">Category:</label>
                 <select 
                   value={filter}
                   onChange={(e) => setFilter(e.target.value)}
                   className="bg-neutral-950 border border-neutral-800 text-white text-sm rounded-lg px-4 py-2.5 focus:outline-none focus:border-green-500 transition cursor-pointer appearance-none pr-10 relative"
                 >
                   <option value="All">All Projects</option>
                   <option value="Caption Video">Caption Video</option>
                   <option value="AI Edited Video">AI Edited Video</option>
                 </select>
              </div>
            </div>

            {/* Projects List */}
            <div className="bg-neutral-950 border border-neutral-900 rounded-2xl pb-16">
               {filteredProjects.length > 0 ? (
                 <div className="overflow-visible">
                   <table className="w-full text-left border-collapse">
                     <thead>
                       <tr className="border-b border-neutral-800 bg-neutral-900/40">
                         <th className="p-5 text-sm font-medium text-gray-400">Project Name</th>
                         <th className="p-5 text-sm font-medium text-gray-400">Category</th>
                         <th className="p-5 text-sm font-medium text-gray-400">Date</th>
                         <th className="p-5 text-sm font-medium text-gray-400">Duration</th>
                         <th className="p-5 text-sm font-medium text-gray-400 text-right">Actions</th>
                       </tr>
                     </thead>
                     <tbody className="divide-y divide-neutral-900">
                       {filteredProjects.map((project) => (
                         <tr key={project.id} className="hover:bg-neutral-900/30 transition-colors duration-200 cursor-pointer">
                           <td className="p-5 flex items-center gap-4">
                              <div className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded flex items-center justify-center">
                                 <svg className="w-5 h-5 text-green-500" fill="currentColor" viewBox="0 0 24 24">
                                   <path d="M4 6a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm4 2v8l6-4-6-4z"/>
                                 </svg>
                              </div>
                              <span className="text-white font-medium">{project.name}</span>
                           </td>
                           <td className="p-5">
                              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-neutral-800 text-gray-300 border border-neutral-700">
                                {project.category}
                              </span>
                           </td>
                           <td className="p-5 text-gray-400 text-sm">{project.date}</td>
                           <td className="p-5 text-gray-400 text-sm">{project.duration}</td>
                           <td className="p-5 text-right relative">
                              {/* Edit (Pen) Icon */}
                              <button 
                                onClick={() => setOpenDropdownId(openDropdownId === project.id ? null : project.id)}
                                className="text-gray-500 hover:text-green-500 transition p-2 hover:bg-neutral-900 rounded-lg"
                              >
                                 <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                 </svg>
                              </button>
                              
                              {/* Dropdown Menu */}
                              {openDropdownId === project.id && (
                                <div className="absolute right-8 top-10 mt-1 w-40 bg-neutral-900 border border-neutral-800 rounded-lg shadow-2xl overflow-hidden z-20 text-left">
                                  <button className="w-full text-left px-4 py-2.5 text-sm text-gray-300 hover:bg-neutral-800 hover:text-white transition">Re-edit</button>
                                  <button className="w-full text-left px-4 py-2.5 text-sm text-gray-300 hover:bg-neutral-800 hover:text-white transition">Rename</button>
                                  <button className="w-full text-left px-4 py-2.5 text-sm text-red-500 hover:bg-neutral-800 transition">Delete</button>
                                </div>
                              )}
                           </td>
                         </tr>
                       ))}
                     </tbody>
                   </table>
                 </div>
               ) : (
                 <div className="p-12 text-center text-gray-500">
                    No projects found for this category.
                 </div>
               )}
            </div>
            
         </div>
      </main>
    </div>
  );
} 