import { forwardRef } from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, invalid, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-11 w-full rounded-md border bg-white px-3 text-base outline-none transition-colors",
        "placeholder:text-gray-400",
        "focus:border-[#2E7D45] focus:ring-2 focus:ring-[#2E7D45]/30",
        invalid
          ? "border-red-500 focus:border-red-500 focus:ring-red-500/30"
          : "border-gray-300",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
