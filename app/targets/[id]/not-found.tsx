import Link from "next/link";

export default function TargetNotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-6 text-center">
      <h1 className="text-xl font-semibold text-gray-900">Project not found</h1>
      <p className="mt-2 max-w-sm text-sm text-gray-600">
        This project doesn&apos;t exist, or it belongs to a different workspace.
      </p>
      <Link
        href="/projects"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-[#2E7D45] px-5 text-base font-medium text-white hover:bg-[#266b3a]"
      >
        Back to projects
      </Link>
    </main>
  );
}
