"use client";
import Link from "next/link";

export default function DashboardPage() {
  // Ye dummy data hai recent activities show karne ke liye
  const recentVideos = [
    { id: 1, name: "Podcast_Ep_12.mp4", date: "Oct 1, 2026", status: "Edited", duration: "14:20" },
    { id: 2, name: "Vlog_Islamabad_Trip.mp4", date: "Sep 28, 2026", status: "Draft", duration: "08:45" },
    { id: 3, name: "Tech_Review_Urdu.mp4", date: "Sep 25, 2026", status: "Exported", duration: "11:10" },
  ];

  return (
    <div className="min-h-screen bg-black pt-32 pb-20 px-6">
      
      {/* Background Subtle Glow */}
      <div className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] bg-green-500/5 blur-[150px] rounded-full"></div>
      </div>

      <div className="container mx-auto max-w-6xl relative z-10">
        
        {/* Header Section */}
        <div className="mb-12 border-b border-neutral-900 pb-8">
           <h1 className="text-4xl md:text-5xl font-extrabold text-white mb-4 tracking-tight">Workspace</h1>
           <div className="flex items-center gap-3 text-lg font-medium">
             <span className="bg-green-500/10 text-green-500 px-3 py-1 rounded-md border border-green-500/20">Roman Urdu Captions</span>
             <span className="text-neutral-600">•</span>
             <span className="text-gray-400">AI-Assisted Editing</span>
           </div>
        </div>

        {/* Main Action Area */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-16">
           
           {/* Upload / Create New Project Box */}
           <div className="lg:col-span-2 bg-neutral-950 border-2 border-neutral-800 border-dashed rounded-2xl p-12 flex flex-col items-center justify-center hover:bg-neutral-900/80 hover:border-green-500/50 transition-all duration-300 cursor-pointer group shadow-lg">
              <div className="w-16 h-16 bg-neutral-900 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 group-hover:bg-green-500/10 transition-all duration-300">
                 <svg className="w-8 h-8 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                 </svg>
              </div>
              <h3 className="text-2xl font-bold text-white mb-2">Create New Project</h3>
              <p className="text-gray-500 text-center max-w-md">
                Click here or drag and drop your video to start removing silence, filler words, and adding captions.
              </p>
           </div>

           {/* Quick Tools Widget */}
           <div className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8 shadow-lg">
              <h3 className="text-xl font-semibold text-white mb-6">Quick Tools</h3>
              <ul className="space-y-4">
                <li className="flex items-center gap-4 text-gray-400 hover:text-white cursor-pointer transition group">
                   <div className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded-lg flex items-center justify-center group-hover:border-green-500/50 transition">
                     ✂️
                   </div>
                   <span className="font-medium">Silence Removal</span>
                </li>
                <li className="flex items-center gap-4 text-gray-400 hover:text-white cursor-pointer transition group">
                   <div className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded-lg flex items-center justify-center group-hover:border-green-500/50 transition">
                     📝
                   </div>
                   <span className="font-medium">Auto Captions</span>
                </li>
                <li className="flex items-center gap-4 text-gray-400 hover:text-white cursor-pointer transition group">
                   <div className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded-lg flex items-center justify-center group-hover:border-green-500/50 transition">
                     📱
                   </div>
                   <span className="font-medium">Auto Reframing</span>
                </li>
              </ul>
           </div>
        </div>

        {/* Recent Activity Section (Bottom) */}
        <div>
           <div className="flex justify-between items-center mb-6">
             <h2 className="text-2xl font-bold text-white">Recent Activity</h2>
             <Link href="#" className="text-sm font-medium text-green-500 hover:text-green-400 transition">View All Projects</Link>
           </div>
           
           <div className="bg-neutral-950 border border-neutral-900 rounded-2xl overflow-hidden shadow-lg">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-800 bg-neutral-900/40">
                      <th className="p-5 text-sm font-medium text-gray-400">Project Name</th>
                      <th className="p-5 text-sm font-medium text-gray-400">Date Modified</th>
                      <th className="p-5 text-sm font-medium text-gray-400">Duration</th>
                      <th className="p-5 text-sm font-medium text-gray-400">Status</th>
                      <th className="p-5 text-sm font-medium text-gray-400 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800">
                    {recentVideos.map((video) => (
                      <tr key={video.id} className="hover:bg-neutral-900/50 transition-colors duration-200">
                        <td className="p-5 flex items-center gap-4">
                           <div className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded flex items-center justify-center">
                              <svg className="w-5 h-5 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M4 6a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm4 2v8l6-4-6-4z"/>
                              </svg>
                           </div>
                           <span className="text-white font-medium">{video.name}</span>
                        </td>
                        <td className="p-5 text-gray-400 text-sm">{video.date}</td>
                        <td className="p-5 text-gray-400 text-sm">{video.duration}</td>
                        <td className="p-5">
                           <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                             video.status === 'Edited' ? 'bg-green-500/10 text-green-500 border border-green-500/20' : 
                             video.status === 'Exported' ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20' : 
                             'bg-neutral-800 text-gray-400 border border-neutral-700'
                           }`}>
                             {video.status}
                           </span>
                        </td>
                        <td className="p-5 text-right">
                           <button className="text-gray-500 hover:text-white transition p-2 hover:bg-neutral-800 rounded-lg">
                             <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h.01M12 12h.01M19 12h.01M6 12a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0z" />
                             </svg>
                           </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
           </div>
        </div>

      </div>
    </div>
  );
}