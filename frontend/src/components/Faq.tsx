"use client";
import { useState } from "react";

const faqs = [
  {
    question: "What exactly is PakCut?",
    answer: "PakCut is an AI-powered video editing tool designed specifically for Digital content creators. It automates repetitive tasks like removing dead air (silence), extracting filler words, and generating captions, so you can focus on storytelling."
  },
  {
    question: "Does it support Roman Urdu and Code-Mixed speech?",
    answer: "Yes, absolutely! PakCut’s core strength is its ability to understand and generate accurate captions for Roman Urdu and Urdu-English code-mixed speech, which standard English AI models often struggle with."
  },
  {
    question: "Am I in control of the AI edits?",
    answer: "Yes. PakCut operates on a philosophy of transparency. The AI suggests and applies edits, but you can review every single change in the 'Edit Log' and choose to 'Keep' or 'Undo' them before exporting the final video."
  },
  {
    question: "Can it replace professional software like Premiere Pro?",
    answer: "No, PakCut is built as a Final Year Project aimed at speeding up the 'rough cut' phase of editing. It is not meant to replace full-fledged professional video editors, but rather to complement them by handling the tedious prep work."
  }
];

export default function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section className="py-24 bg-neutral-950 text-white border-t border-neutral-900" id="faq">
      <div className="container mx-auto px-6 max-w-3xl">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-bold mb-4">Frequently Asked <span className="text-green-500">Questions</span></h2>
          <p className="text-gray-400">Everything you need to know about how PakCut works.</p>
        </div>

        <div className="space-y-4">
          {faqs.map((faq, idx) => (
            <div 
              key={idx} 
              className="bg-black border border-neutral-800 rounded-xl overflow-hidden transition-all duration-300"
            >
              <button 
                onClick={() => setOpenIndex(openIndex === idx ? null : idx)}
                className="w-full flex justify-between items-center p-6 text-left focus:outline-none"
              >
                <span className="font-medium text-lg">{faq.question}</span>
                <span className="text-green-500 text-2xl ml-4">
                  {openIndex === idx ? "−" : "+"}
                </span>
              </button>
              
              {openIndex === idx && (
                <div className="px-6 pb-6 text-gray-400 leading-relaxed border-t border-neutral-900 pt-4">
                  {faq.answer}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}