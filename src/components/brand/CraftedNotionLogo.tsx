import { cn } from '@/lib/utils';

interface CraftedNotionLogoProps {
  variant?: 'auto' | 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CraftedNotionLogoProps['size']>, string> = {
  sm: 'h-9 w-auto',
  md: 'h-12 w-auto',
  lg: 'h-14 w-auto',
};

/**
 * Vector lockup faithful to the Crafted Notion architectural bracket logo:
 * - Only Black (#0A0A0A), White (#FFFFFF), and Crafted Red (#D9232A)
 * - Continuous shared vertical red `t` stem aligning `Crafted` over `Notion.`
 * - Clean open L-brackets framing top-right and bottom-left without colliding with glyphs
 */
export function CraftedNotionLogo({
  variant = 'auto',
  size = 'md',
  showSubtitle = true,
  className,
}: CraftedNotionLogoProps) {
  const inkClass =
    variant === 'dark'
      ? 'text-white'
      : variant === 'light'
        ? 'text-[#0A0A0A]'
        : 'text-foreground';

  const subtitleClass =
    variant === 'dark'
      ? 'border-white/20 text-white/75'
      : variant === 'light'
        ? 'border-[#E5E5E5] text-[#525252]'
        : 'border-border text-muted-foreground';

  return (
    <div className={cn('inline-flex items-center gap-3 select-none', inkClass, className)}>
      <svg
        viewBox="0 0 216 90"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Crafted Notion"
        className={cn('shrink-0', SIZE_CLASSES[size])}
      >
        {/* Top-right open architectural L-bracket */}
        <path
          d="M107 9H183V43"
          stroke="currentColor"
          strokeWidth="4.25"
          strokeLinecap="square"
        />
        {/* Bottom-left open architectural L-bracket */}
        <path
          d="M27 47V81H107"
          stroke="currentColor"
          strokeWidth="4.25"
          strokeLinecap="square"
        />

        {/* Shared continuous Crafted Red vertical stem + crossbar connecting `Crafted` and `Notion` */}
        <path
          d="M107 18V72"
          stroke="#D9232A"
          strokeWidth="4.25"
          strokeLinecap="square"
        />
        <path
          d="M99.5 27.5H114.5"
          stroke="#D9232A"
          strokeWidth="4"
          strokeLinecap="square"
        />

        {/* Line 1: Craf | t | ed */}
        <text
          x="97"
          y="42"
          textAnchor="end"
          fontFamily="'Inter', system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.6"
          fill="currentColor"
        >
          Craf
        </text>
        <text
          x="115"
          y="42"
          textAnchor="start"
          fontFamily="'Inter', system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.6"
          fill="#D9232A"
        >
          ed
        </text>

        {/* Line 2: No | t | ion. */}
        <text
          x="97"
          y="71"
          textAnchor="end"
          fontFamily="'Inter', system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.6"
          fill="#D9232A"
        >
          No
        </text>
        <text
          x="115"
          y="71"
          textAnchor="start"
          fontFamily="'Inter', system-ui, sans-serif"
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.6"
          fill="currentColor"
        >
          ion
        </text>
        {/* Crisp architectural square period */}
        <rect x="166" y="65.5" width="5.5" height="5.5" fill="currentColor" />
      </svg>

      {showSubtitle && (
        <span
          className={cn(
            'border-l pl-3 text-xs font-semibold uppercase tracking-[0.14em]',
            subtitleClass
          )}
        >
          Studio CRM
        </span>
      )}
    </div>
  );
}

/** Compact circular monogram mark for collapsed desktop sidebar and mobile top bar */
export function CraftedNotionMark({ className }: { className?: string }) {
  return (
    <span
      title="Crafted Notion - Studio CRM"
      className={cn(
        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-card font-sans text-sm font-bold tracking-tight text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]',
        className
      )}
    >
      C<span className="text-primary">N</span>
      <span className="ml-[1px] inline-block h-1.5 w-1.5 bg-foreground" aria-hidden="true" />
    </span>
  );
}
