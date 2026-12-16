import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/authContext';

interface SectionPlaceholderPageProps {
  title: string;
  description: string;
  phaseLabel: string;
  ctaLabel?: string;
  ctaTo?: string;
}

export function SectionPlaceholderPage({
  title,
  description,
  phaseLabel,
  ctaLabel = 'Review Today',
  ctaTo = '/today',
}: SectionPlaceholderPageProps) {
  const { profile } = useAuth();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            {phaseLabel}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">
            {title}
          </h1>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{title} workspace ready</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-base text-muted-foreground">
            Signed in as <strong className="text-foreground">{profile?.full_name ?? 'Studio User'}</strong>{' '}
            ({profile?.role ?? 'member'}).
          </p>
          <Link to={ctaTo}>
            <Button>{ctaLabel}</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
