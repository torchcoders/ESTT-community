'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export default function StudentAdBanner({ ad, variant = 'card' }) {
    const [dismissedAdId, setDismissedAdId] = useState(null);
    if (!ad || dismissedAdId === ad.id) return null;

    const isBanner = variant === 'banner';

    return (
        <div className="relative mx-auto w-full max-w-5xl">
            <Link
                href={`/ad/${ad.id}`}
                aria-label={`Annonce sponsorisée : ${ad.title}`}
                className={cn(
                    'group block overflow-hidden rounded-xl border border-emerald-600/20 bg-card transition-colors hover:border-emerald-600/50',
                    isBanner && 'md:flex md:items-center'
                )}
            >
                <div className={cn(
                    'relative aspect-video shrink-0 overflow-hidden bg-muted',
                    isBanner && 'md:w-1/3'
                )}>
                    {ad.type === 'video' && ad.url ? (
                        <video
                            src={ad.url}
                            className="h-full w-full object-cover"
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            onMouseEnter={(event) => event.currentTarget.play()}
                            onMouseLeave={(event) => event.currentTarget.pause()}
                        />
                    ) : ad.url ? (
                        <Image
                            src={ad.url}
                            alt={ad.title || 'Annonce sponsorisée'}
                            fill
                            sizes={isBanner ? '(max-width: 768px) 100vw, 33vw' : '(max-width: 768px) 100vw, 80vw'}
                            className="object-cover"
                        />
                    ) : null}
                    <Badge className="absolute left-3 top-3 border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700">
                        Sponsorisée
                    </Badge>
                </div>

                <div className={cn('p-4 md:p-5', isBanner && 'md:flex-1')}>
                    <h3 className="line-clamp-2 text-base font-bold text-foreground transition-colors group-hover:text-emerald-700 dark:group-hover:text-emerald-400 md:text-lg">
                        {ad.title}
                    </h3>
                    {ad.description && (
                        <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                            {ad.description}
                        </p>
                    )}
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                        Voir l&apos;annonce
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                </div>
            </Link>

            <button
                type="button"
                aria-label="Masquer cette annonce"
                onClick={() => setDismissedAdId(ad.id)}
                className="absolute right-2 top-2 z-20 flex h-6 w-6 items-center justify-center bg-white/90 text-gray-500 transition-colors hover:bg-gray-200"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}
