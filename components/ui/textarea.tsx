import { forwardRef } from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, invalid, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "min-h-[88px] w-full resize-y rounded-md border bg-white px-3 py-2 text-base outline-none transition-colors",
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
Textarea.displayName = "Textarea";
