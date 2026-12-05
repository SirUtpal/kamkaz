import React from "react";
import { cn } from "cn";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  markOnly?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: "h-8 w-8 rounded-lg", svg: "h-5 w-5", title: "text-sm", sub: "text-[10px]" },
  md: { box: "h-9 w-9 rounded-lg", svg: "h-5 w-5", title: "text-[15px]", sub: "text-[11px]" },
  lg: { box: "h-12 w-12 rounded-xl", svg: "h-7 w-7", title: "text-2xl", sub: "text-xs" },
};

/**
 * Custom geometric KamKaz mark: interlocking operational task grid with deep
 * emerald-teal anchor blocks and a warm amber-ochre momentum node.
 */
export function BrandLogo({
  size = "md",
  markOnly = false,
  showSubtitle = false,
  subtitle = "PW-IOI Operations",
  className,
}: BrandLogoProps) {
  const s = SIZE_MAP[size];

  return (
    <div className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <div
        className={cn(
          "flex items-center justify-center bg-[#0F766E] text-white shadow-xs ring-1 ring-[#115E59]/30 shrink-0",
          s.box
        )}
      >
        <svg
          viewBox="0 0 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={s.svg}
          aria-hidden="true"
        >
          {/* Left vertical anchor spine */}
          <rect x="4" y="4" width="5.5" height="20" rx="2" fill="currentColor" />
          {/* Top-right node bar */}
          <rect
            x="12"
            y="4"
            width="12"
            height="6.5"
            rx="2"
            fill="currentColor"
            fillOpacity="0.92"
          />
          {/* Middle-right interlocking block */}
          <rect
            x="12"
            y="12.5"
            width="7.5"
            height="5.5"
            rx="1.75"
            fill="#F59E0B"
          />
          {/* Bottom-right forward flow bar */}
          <rect
            x="12"
            y="20"
            width="12"
            height="4"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.72"
          />
          {/* Accent active indicator node */}
          <circle cx="22.25" cy="15.25" r="2.25" fill="#FDE68A" />
        </svg>
      </div>

      {!markOnly && (
        <div className="flex flex-col leading-none">
          <span
            className={cn(
              "font-bold tracking-tight text-slate-900",
              s.title
            )}
          >
            Kam<span className="text-[#0F766E]">Kaz</span>
          </span>
          {showSubtitle && (
            <span className={cn("mt-1 font-medium text-slate-500", s.sub)}>
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
