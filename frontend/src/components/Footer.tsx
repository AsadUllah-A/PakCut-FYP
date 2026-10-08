import Link from "next/link";
import { FOOTER_PRODUCT_LINKS, FOOTER_SUPPORT_LINKS } from "@/lib/constants";

export default function Footer() {
  return (
    <footer className="bg-black text-white border-t border-neutral-900 pt-16 pb-8">
      <div className="container mx-auto px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          
          <div className="col-span-1 md:col-span-2">
            {/* Footer Logo Image with Text Back */}
            <Link href="/" className="flex items-center gap-3 mb-6 text-3xl font-bold tracking-tight w-fit">
               <img src="/logo.png" alt="PakCut Logo" className="h-10 md:h-12 w-auto" />
               <span>Pak<span className="text-green-500">Cut</span></span>
            </Link>
            <p className="text-gray-400 max-w-sm mb-6">
              An Automated AI-Powered Video Editing Tool for Digital Content Creators. (Final Year Project)
            </p>
          </div>

          <div>
            <h4 className="font-semibold text-lg mb-4 text-white">Product</h4>
            <ul className="space-y-3 text-gray-400">
              {FOOTER_PRODUCT_LINKS.map((link) => (
                <li key={link.name}>
                  <Link href={link.href} className="hover:text-green-500 transition">{link.name}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-lg mb-4 text-white">Support & Legal</h4>
            <ul className="space-y-3 text-gray-400">
              {FOOTER_SUPPORT_LINKS.map((link) => (
                <li key={link.name}>
                  <Link href={link.href} className="hover:text-green-500 transition">{link.name}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="border-t border-neutral-900 pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-sm text-gray-600">
          <p>© {new Date().getFullYear()} PakCut. All rights reserved.</p>
          <p>Final Year Project</p>
        </div>
      </div>
    </footer>
  );
}