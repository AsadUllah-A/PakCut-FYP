export default function PrivacyPage() {
  return (
    <div className="pt-32 pb-20 px-6">
      <div className="container mx-auto max-w-3xl bg-neutral-950 border border-neutral-900 rounded-2xl p-8 md:p-12">
        <h1 className="text-3xl md:text-4xl font-bold mb-8">Privacy <span className="text-green-500">Policy</span></h1>
        
        <div className="space-y-6 text-gray-400 leading-relaxed">
          <p>Last updated: {new Date().toLocaleDateString()}</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">1. Introduction</h2>
          <p>Welcome to PakCut. PakCut is an automated AI-powered video editing tool developed as a Final Year Project. This Privacy Policy explains how we collect, use, and protect your information when you use our website and services.</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">2. Data We Collect</h2>
          <p>Since this is a Final Year Project, we limit the collection of personal data. The only data processed is the video content you upload for editing purposes. These videos are processed for the sole purpose of generating the requested edits (such as silence removal and captions).</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">3. Data Security</h2>
          <p>Your privacy is important to us. Videos processed through PakCut are not permanently stored or used to train public AI models outside the scope of this academic project.</p>

          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">4. Contact Us</h2>
          <p>If you have any questions about this Privacy Policy, please contact us at: <a href="mailto:support.pakcut@gmail.com" className="text-green-500 hover:underline">support.pakcut@gmail.com</a>.</p>
        </div>
      </div>
    </div>
  );
}