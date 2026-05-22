import { Wordmark } from "@/components/wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col items-center justify-start bg-gray-50 px-5 pt-10 pb-12 outline-none sm:justify-center sm:pt-12"
    >
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Wordmark />
        </div>
        {children}
      </div>
    </main>
  );
}
