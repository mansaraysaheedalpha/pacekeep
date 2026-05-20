import Link from "next/link";
import { cn } from "@/lib/utils";

export function AuthToggle({ active }: { active: "signin" | "signup" }) {
  return (
    <div className="mb-6 flex rounded-lg bg-gray-100 p-1 text-sm font-medium">
      <ToggleLink href="/signin" label="Sign in" active={active === "signin"} />
      <ToggleLink href="/signup" label="Sign up" active={active === "signup"} />
    </div>
  );
}

function ToggleLink({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex-1 rounded-md py-2 text-center transition-colors",
        active
          ? "bg-white text-[#2E7D45] shadow-sm"
          : "text-gray-600 hover:text-gray-900",
      )}
    >
      {label}
    </Link>
  );
}
