"use client";

export default function SupportPage() {
  return (
    <div className="pt-32 pb-20 px-6">
      <div className="container mx-auto max-w-2xl">
        <div className="text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-bold mb-4">
            Contact <span className="text-green-500">Support</span>
          </h1>
          <p className="text-gray-400">
            Have a question or facing an issue? Fill out the form below and we'll get back to you.
          </p>
        </div>

        <div className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8">
          <form className="space-y-6" onSubmit={(e) => e.preventDefault()}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">Full Name</label>
                <input 
                  type="text" 
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                  placeholder="John Doe"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">Email Address</label>
                <input 
                  type="email" 
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                  placeholder="john@example.com"
                />
              </div>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Message Description</label>
              <textarea 
                rows={5}
                className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-green-500 transition"
                placeholder="How can we help you?"
              ></textarea>
            </div>

            <button type="submit" className="w-full bg-green-500 text-black font-bold py-4 rounded-lg hover:bg-green-400 transition">
              Send Message
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}