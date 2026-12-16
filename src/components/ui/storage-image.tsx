import { useEffect, useState } from 'react';
import { getCachedSignedUrl } from '@/lib/signedUrlCache';
import { cn } from '@/lib/utils';

interface StorageImageProps {
  path: string | null | undefined;
  alt: string;
  width: number;
  height: number;
  thumbWidth?: number;
  className?: string;
}

/**
 * Lazy-loaded, async-decoded storage image with explicit dimensions (zero CLS),
 * cached signed URL resolution, and blurred placeholder fade-in.
 */
export function StorageImage({
  path,
  alt,
  width,
  height,
  thumbWidth = 400,
  className,
}: StorageImageProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    if (!path) {
      setSrc(null);
      return;
    }
    void getCachedSignedUrl(path, { thumbWidth }).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [path, thumbWidth]);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-secondary/70',
        className
      )}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 scale-105 bg-gradient-to-br from-secondary via-muted to-secondary blur-sm transition-opacity duration-200"
        />
      )}
      {src && (
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          className={cn(
            'h-full w-full object-cover transition-opacity duration-200 ease-out',
            loaded ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}
    </div>
  );
}
