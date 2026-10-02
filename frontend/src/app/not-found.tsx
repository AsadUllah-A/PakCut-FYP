import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[70vh] px-6 text-center">
      <h2 className="text-8xl font-bold text-green-500 mb-4">404</h2>
      <h3 className="text-2xl font-semibold text-white mb-6">Page Not Found</h3>
      <p className="text-gray-400 mb-8 max-w-md">
        The page you are looking for doesn't exist or has been moved.
      </p>
      <Link href="/" className="bg-white text-black px-8 py-3 rounded-full font-semibold hover:bg-green-500 transition">
        Return Home
      </Link>
    </div>
  );
}