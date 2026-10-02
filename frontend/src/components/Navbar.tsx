"use client";
import Link from "next/link";
import { useState } from "react";
import { NAV_LINKS } from "@/lib/constants";

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <nav className="fixed w-full z-50 bg-black/80 backdrop-blur-md border-b border-neutral-900">
      <div className="container mx-auto px-6 py-4 flex justify-between items-center">
        {/* Logo Image with Text */}
        <Link href="/" className="flex items-center gap-2 text-2xl font-bold tracking-tighter">
          <img src="/logo.png" alt="PakCut Logo" className="h-8 md:h-10 w-auto" />
          <span>Pak<span className="text-green-500">Cut</span></span>
        </Link>

        {/* Desktop Nav - Using normal <a> tags to fix the hash scroll issue */}
        <div className="hidden md:flex items-center gap-8 text-sm font-medium text-gray-300">
          {NAV_LINKS.map((link) => (
            <a key={link.name} href={link.href} className="hover:text-green-500 transition">
              {link.name}
            </a>
          ))}
        </div>

        <div className="hidden md:block">
          <Link href="/login" className="bg-green-500 text-black px-5 py-2.5 rounded-full font-semibold hover:bg-green-400 transition">
            Start for free
          </Link>
        </div>

        {/* Mobile Menu Button */}
        <button className="md:hidden text-white" onClick={() => setIsOpen(!isOpen)}>
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            {isOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </div>

      {/* Mobile Nav */}
      {isOpen && (
        <div className="md:hidden bg-neutral-950 border-b border-neutral-900 px-6 py-4 space-y-4">
          {NAV_LINKS.map((link) => (
            <a key={link.name} href={link.href} className="block text-gray-300 hover:text-green-500" onClick={() => setIsOpen(false)}>
              {link.name}
            </a>
          ))}
          <Link href="/login" onClick={() => setIsOpen(false)} className="block text-center bg-green-500 text-black px-5 py-2.5 rounded-full font-semibold">
            Start for free
          </Link>
        </div>
      )}
    </nav>
  );
}