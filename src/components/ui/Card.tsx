import React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={twMerge(
        clsx("rounded-xl border border-[#DFE3EA] bg-white p-4", className)
      )}
      {...props}
    >
      {children}
    </div>
  );
}
