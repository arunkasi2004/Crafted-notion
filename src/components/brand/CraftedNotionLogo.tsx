import { cn } from '@/lib/utils';

interface CraftedNotionLogoProps {
  variant?: 'light' | 'dark';
  showSubtitle?: boolean;
  className?: string;
}

/**
 * Vector lockup faithful to the Crafted Notion architectural bracket logo.
 * Use variant="light" on white/off-white surfaces and variant="dark" on dark headers.
 */
export function CraftedNotionLogo({
  variant = 'light',
  showSubtitle = true,
  className,
}: CraftedNotionLogoProps) {
  const ink = variant === 'dark' ? '#FFFFFF' : '#111111';
  const accent = '#D9232A';

  return (
    <div className={cn('inline-flex items-center gap-3 select-none', className)}>
      <svg
        width="136"
        height="52"
        viewBox="0 0 220 84"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Crafted Notion"
        className="shrink-0"
      >
        {/* Top-right architectural bracket */}
        <path
          d="M110 8H182V38"
          stroke={ink}
          strokeWidth="4.5"
          strokeLinecap="square"
        />
        {/* Bottom-left architectural bracket */}
        <path
          d="M34 44V76H106"
          stroke={ink}
          strokeWidth="4.5"
          strokeLinecap="square"
        />

        {/* Line 1: Craf + ted */}
        <text
          x="16"
          y="39"
          fontFamily="'Plus Jakarta Sans', Inter, system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.5"
        >
          <tspan fill={ink}>Craf</tspan>
          <tspan fill={accent}>ted</tspan>
        </text>

        {/* Line 2: Not + ion + square dot */}
        <text
          x="44"
          y="69"
          fontFamily="'Plus Jakarta Sans', Inter, system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.5"
        >
          <tspan fill={accent}>Not</tspan>
          <tspan fill={ink}>ion</tspan>
        </text>
        <rect x="192" y="62" width="7" height="7" fill={ink} />
      </svg>

      {showSubtitle && (
        <span
          className={cn(
            'border-l pl-3 text-xs font-semibold uppercase tracking-[0.14em]',
            variant === 'dark'
              ? 'border-white/25 text-white/80'
              : 'border-border text-muted-foreground'
          )}
        >
          Studio CRM
        </span>
      )}
    </div>
  );
}
