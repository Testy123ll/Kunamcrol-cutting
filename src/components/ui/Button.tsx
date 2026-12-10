import React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-[#0F62FE] text-white hover:bg-[#0B4ED1]",
        secondary: "bg-[#EDF4FF] text-[#0F62FE] hover:bg-[#DCEAFE]",
        outline: "border border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F7F8FA]",
        destructive: "bg-[#991B1B] text-white hover:bg-[#7F1D1D]",
        ghost: "text-[#5A6475] hover:bg-[#F7F8FA] hover:text-[#151922]",
      },
      size: {
        sm: "min-h-10 px-3 text-xs",
        md: "min-h-12 px-4 text-sm",
        lg: "min-h-12 px-5 text-base",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <button
      className={twMerge(clsx(buttonVariants({ variant, size }), className))}
      {...props}
    />
  );
}
