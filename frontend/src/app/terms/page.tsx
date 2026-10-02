export default function TermsPage() {
  return (
    <div className="pt-32 pb-20 px-6">
      <div className="container mx-auto max-w-3xl bg-neutral-950 border border-neutral-900 rounded-2xl p-8 md:p-12">
        <h1 className="text-3xl md:text-4xl font-bold mb-8">Terms & <span className="text-green-500">Conditions</span></h1>
        
        <div className="space-y-6 text-gray-400 leading-relaxed">
          <p>Last updated: {new Date().toLocaleDateString()}</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">1. Agreement to Terms</h2>
          <p>By accessing or using PakCut, you agree to be bound by these Terms & Conditions. PakCut is developed strictly as an academic Final Year Project.</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">2. Use of Service</h2>
          <p>PakCut provides AI-assisted video editing features including silence removal, Roman Urdu captions, and manual trimming. We do not guarantee 100% accuracy in AI processing. Users should utilize the "Edit Review" feature to verify all automated changes before exporting.</p>
          
          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">3. Limitations of Liability</h2>
          <p>Because this is a Final Year Project prototype, the service is provided "as is". We are not responsible for any data loss, rendering errors, or project delays caused by the use of PakCut.</p>

          <h2 className="text-2xl font-semibold text-white mt-8 mb-4">4. Contact Us</h2>
          <p>If you have any questions about these Terms, please contact us at: <a href="mailto:support.pakcut@gmail.com" className="text-green-500 hover:underline">support.pakcut@gmail.com</a>.</p>
        </div>
      </div>
    </div>
  );
}