export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#059dc6" />
        <circle cx="16" cy="16" r="9" fill="none" stroke="#fff" strokeWidth="2" opacity=".55" />
        <circle cx="16" cy="16" r="4.5" fill="none" stroke="#fff" strokeWidth="2" />
        <path d="M16 16 L24 9" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="16" cy="16" r="1.8" fill="#fff" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight">Market Radar</span>
    </span>
  );
}
