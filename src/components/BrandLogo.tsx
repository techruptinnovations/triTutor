import Image from "next/image";
import React from "react";

interface BrandLogoProps {
  /** Icon display size; "sm" is used in compact headers like the classroom bar. */
  size?: "sm" | "md";
  /** Whether to render the "Lighthouse Tutor" wordmark beside the icon. */
  showText?: boolean;
  /** Optional subtitle displayed beneath the wordmark. */
  subtitle?: string;
  /** Optional text size variant for the wordmark. */
  titleSize?: "base" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: { px: 36, cls: "h-9 w-9" },
  md: { px: 40, cls: "h-10 w-10" }
} as const;

/** Shared Lighthouse Tutor brand mark used across navigation, auth, and classroom headers. */
export function BrandLogo({
  size = "md",
  showText = true,
  subtitle,
  titleSize = "lg",
  className = ""
}: BrandLogoProps) {
  const { px, cls } = SIZE_MAP[size];

  return (
    <div className={`flex items-center gap-2.5 ${className}`.trim()}>
      <Image
        src="/logo.png"
        alt="Lighthouse Tutor logo"
        width={px}
        height={px}
        priority
        className={`${cls} shrink-0 object-contain`}
      />
      {showText ? (
        <div>
          <div
            className={`${
              titleSize === "base" ? "text-base" : "text-lg"
            } font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white`}
          >
            Lighthouse Tutor
          </div>
          {subtitle ? (
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{subtitle}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
