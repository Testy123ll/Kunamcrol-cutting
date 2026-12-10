import React, { useId } from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}

export function Input({ label, className, id, ...props }: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-xs font-medium text-[#5A6475]">
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        className={twMerge(
          clsx(
            "min-h-12 w-full rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm text-[#151922] placeholder:text-[#8B95A5] focus:border-[#0F62FE] focus:outline-none",
            className
          )
        )}
        {...props}
      />
    </div>
  );
}
