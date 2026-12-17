import { useEffect, useState, type ReactNode } from 'react';
import { Moon, Sparkles, Sun } from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/lib/themeContext';

const STUDIO_HIGHLIGHTS = [
  'Leads & Follow-ups',
  'Sq Ft Site Visits',
  'Mood Boards & POs',
  'Live Budget vs Spent',
] as const;

export function AuthEditorialShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    setIsDesktop(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <main className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-12">
      {/* Left Architectural Showcase (Desktop) */}
      {isDesktop && (
        <section
          aria-label="Crafted Notion Interior Architecture Showcase"
          className="relative col-span-7 flex min-h-screen flex-col justify-between overflow-hidden bg-[#0A0A0A] p-10 xl:p-12 text-white"
        >
          <img
            src="/images/studio-signin-hero.jpg"
            width={1024}
            height={1280}
            alt="Minimalist architectural living room with dark fluted walnut cabinetry, travertine table, and crimson ceramic vessel"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-85"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-[#0A0A0A]/45 to-[#0A0A0A]/55"
          />

          {/* Top Studio Tag */}
          <div className="relative z-10 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/70 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-white">
              <span className="h-2 w-2 rounded-full bg-[#D9232A]" aria-hidden="true" />
              <span>Interior Design Studio CRM</span>
            </div>
            <span className="rounded-full border border-white/15 bg-black/65 px-3 py-1 text-xs font-medium text-white/85">
              Enquiry → Handover
            </span>
          </div>

          {/* Bottom Editorial Statement & Material Swatches */}
          <div className="relative z-10 max-w-xl space-y-6">
            <div className="space-y-3">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#F5F5F5]/80">
                <Sparkles className="h-3.5 w-3.5 text-[#D9232A]" aria-hidden="true" />
                <span>Crafted for Spatial Practices</span>
              </p>
              <h2 className="font-headline text-3xl xl:text-4xl font-semibold leading-tight tracking-tight text-white">
                One calm studio desk for enquiries, site measurements, proposals &amp; orders.
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {STUDIO_HIGHLIGHTS.map((item) => (
                <span
                  key={item}
                  className="rounded-full border border-white/20 bg-black/65 px-3.5 py-1.5 text-sm font-medium text-white/90"
                >
                  {item}
                </span>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-white/15 pt-4 text-xs text-white/75">
              <span>Role-scoped access for Owners, Managers, Designers &amp; Site Engineers</span>
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-3.5 w-3.5 rounded-full border border-white/40 bg-[#0A0A0A]" />
                <span className="h-3.5 w-3.5 rounded-full border border-white/40 bg-[#FAFAFA]" />
                <span className="h-3.5 w-3.5 rounded-full border border-white/40 bg-[#D9232A]" />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Right Sign-In / Sign-Up Form Column */}
      <section className="relative flex min-h-screen flex-col justify-between bg-background px-4 py-6 sm:px-8 lg:col-span-5 lg:px-10 xl:px-12 lg:py-8">
        {/* Top Row: Theme Toggle */}
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-4 w-4" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </Button>
        </div>

        <div className="mx-auto my-auto w-full max-w-md space-y-5 py-4">
          {/* Mobile Architectural Hero Strip */}
          {!isDesktop && (
            <div className="relative h-36 w-full overflow-hidden rounded-2xl border border-border bg-[#0A0A0A] shadow-sm">
              <img
                src="/images/studio-signin-hero-sm.jpg"
                width={480}
                height={192}
                alt="Minimalist interior architecture studio space"
                className="h-full w-full object-cover object-center opacity-85"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent"
              />
              <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between text-white">
                <span className="text-xs font-semibold uppercase tracking-[0.14em]">
                  Interior Studio CRM
                </span>
                <span className="inline-flex h-2 w-2 rounded-full bg-[#D9232A]" aria-hidden="true" />
              </div>
            </div>
          )}

          <div className="flex justify-center lg:justify-start">
            <CraftedNotionLogo variant="auto" />
          </div>

          {children}
        </div>

        <p className="text-center text-xs text-muted-foreground lg:text-left">
          Crafted Notion · Built for interior design studios
        </p>
      </section>
    </main>
  );
}
