'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IMAGE_SIZES } from '@/lib/image-constants';
import { cn } from '@/lib/utils';

export default function AnnouncementCarousel({
    announcements,
    currentSlide,
    setCurrentSlide,
    nextSlide,
    prevSlide
}) {
    const [showMobileControls, setShowMobileControls] = useState(false);

    if (!announcements || announcements.length === 0) return null;

    return (
        <section className="py-12 md:py-20 bg-muted/50">
            <div className="container px-4 md:px-6">
                <div className="max-w-2xl mb-8 md:mb-10">
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground mb-2">À ne pas manquer</h2>
                    <p className="text-muted-foreground text-base md:text-lg">Les annonces et événements récents de la communauté.</p>
                </div>

                <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-6 md:grid-cols-2 md:gap-8">
                    <div
                        className="relative w-full aspect-[16/9] rounded-2xl md:rounded-3xl overflow-hidden bg-slate-100 group"
                        onClick={() => setShowMobileControls(true)}
                    >
                        {announcements.map((ann, idx) => {
                            const isActive = idx === currentSlide;
                            return (
                                <div
                                    key={ann.id || idx}
                                    className={cn(
                                        "absolute inset-0 transition-opacity duration-700 ease-in-out",
                                        isActive ? "opacity-100 z-10" : "opacity-0 z-0 pointer-events-none"
                                    )}
                                >
                                    {ann.imageUrl ? (
                                        <Image
                                            src={ann.imageUrl}
                                            alt={ann.title || "Announcement cover"}
                                            fill
                                            sizes={IMAGE_SIZES.ANNOUNCEMENT_HERO}
                                            className={cn("object-cover transition-transform duration-[3000ms] ease-out", isActive ? "scale-100" : "scale-105")}
                                            priority={idx === 0}
                                        />
                                    ) : (
                                        <div
                                            className="w-full h-full"
                                            style={{
                                                background: `linear-gradient(135deg, ${ann.themeColor || '#3b82f6'} 0%, #020617 100%)`
                                            }}
                                        />
                                    )}
                                </div>
                            );
                        })}

                        {/* Navigation & Controls footer */}
                        <div className="absolute bottom-4 sm:bottom-5 left-5 right-5 flex items-center justify-between z-30">
                            <div className="flex items-center gap-1.5 sm:gap-2">
                                {announcements.map((_, idx) => (
                                    <button
                                        key={idx}
                                        onClick={(e) => { e.preventDefault(); setCurrentSlide(idx); }}
                                        className={cn(
                                            "h-1.5 sm:h-2 transition-all duration-300 rounded-full",
                                            idx === currentSlide ? "w-5 sm:w-6 bg-white" : "w-1.5 sm:w-2 bg-white/40 hover:bg-white/60"
                                        )}
                                        aria-label={`Go to slide ${idx + 1}`}
                                    />
                                ))}
                            </div>

                            <div className={cn(
                                "flex items-center gap-2 opacity-0 pointer-events-none transition-opacity duration-200 md:group-hover:opacity-100 md:group-hover:pointer-events-auto",
                                showMobileControls && "max-md:opacity-100 max-md:pointer-events-auto"
                            )}>
                                <button
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); prevSlide(); }}
                                    className="p-1.5 sm:p-2 rounded-full bg-black/45 text-white backdrop-blur-md hover:bg-black/60 transition-all pointer-events-auto border border-white/20"
                                    aria-label="Previous slide"
                                >
                                    <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                                </button>
                                <button
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); nextSlide(); }}
                                    className="p-1.5 sm:p-2 rounded-full bg-black/45 text-white backdrop-blur-md hover:bg-black/60 transition-all pointer-events-auto border border-white/20"
                                    aria-label="Next slide"
                                >
                                    <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                                </button>
                            </div>
                        </div>
                    </div>

                    {announcements[currentSlide] && (() => {
                        const ann = announcements[currentSlide];
                        return (
                            <div className="pt-5 sm:pt-6 md:pt-0">
                                <div className="flex flex-wrap items-center gap-2 mb-3">
                                    {!ann.isAd && ann.clubLogo && (
                                        <div className="relative w-7 h-7 rounded-full overflow-hidden border border-border bg-white shadow-sm shrink-0">
                                            <Image src={ann.clubLogo} alt={ann.clubName || "Club"} fill sizes={IMAGE_SIZES.CLUB_LOGO_SM} className="object-cover" />
                                        </div>
                                    )}
                                    {!ann.isAd && ann.clubName && (
                                        <Badge variant="secondary" className="px-2.5 py-0.5 text-xs">
                                            {ann.clubName}
                                        </Badge>
                                    )}
                                    {ann.isAd ? (
                                        <Badge variant="secondary" className="px-2.5 py-0.5 text-xs">
                                            Sponsorisée
                                        </Badge>
                                    ) : (
                                        <Badge variant="outline" className="px-2.5 py-0.5 text-xs">
                                            {ann.type === 'announcement' ? 'Annonce' : 'Activité'}
                                        </Badge>
                                    )}
                                </div>

                                {ann.isAd ? (
                                    <Link href={`/ad/${ann.id}`} className="block group/link">
                                        <h3 className="text-lg sm:text-2xl md:text-3xl font-bold text-foreground group-hover/link:text-primary transition-colors leading-tight">
                                            {ann.title}
                                        </h3>
                                    </Link>
                                ) : ann.isAdmin ? (
                                    <h3 className="text-lg sm:text-2xl md:text-3xl font-bold text-foreground leading-tight">
                                        {ann.title}
                                    </h3>
                                ) : (
                                    <Link href={`/clubs/${ann.clubId}/posts/${ann.id}`} className="block group/link">
                                        <h3 className="text-lg sm:text-2xl md:text-3xl font-bold text-foreground group-hover/link:text-primary transition-colors leading-tight">
                                            {ann.title}
                                        </h3>
                                    </Link>
                                )}

                                {ann.content && (
                                    <p className="mt-2 text-muted-foreground line-clamp-3 text-xs sm:text-base max-w-3xl">
                                        {ann.content}
                                    </p>
                                )}

                                <div className="flex flex-wrap items-center gap-4 pt-4">
                                    {ann.isAd ? (
                                        <Button asChild size="sm" className="h-8 sm:h-10 rounded-full font-semibold text-xs sm:text-sm px-4 sm:px-6 bg-emerald-600 hover:bg-emerald-700 text-white border-0">
                                            <Link href={`/ad/${ann.id}`}>
                                                Découvrir
                                            </Link>
                                        </Button>
                                    ) : (
                                        !ann.isAdmin && (
                                            <Button asChild size="sm" className="h-8 sm:h-10 rounded-full font-semibold text-xs sm:text-sm px-4 sm:px-6 bg-primary hover:bg-primary/90 text-white border-0">
                                                <Link href={`/clubs/${ann.clubId}/posts/${ann.id}`}>
                                                    <span className="sm:hidden">Accéder</span>
                                                    <span className="hidden sm:inline">Lire la suite</span>
                                                </Link>
                                            </Button>
                                        )
                                    )}
                                    <span className="text-muted-foreground text-[11px] sm:text-sm font-medium shrink-0">
                                        {ann.isAd ? 'Sponsorisé' : new Date(ann.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}
                                    </span>
                                </div>
                            </div>
                        );
                    })()}
                </div>
            </div>
        </section>
    );
}
