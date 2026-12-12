'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ExternalLink, MessageCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { db, get, ref } from '@/lib/firebase';

export default function StudentAdPage() {
    const { adId } = useParams();
    const [ad, setAd] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        let isCurrent = true;

        const fetchAd = async () => {
            if (!db) {
                setLoading(false);
                setLoadError(true);
                return;
            }

            try {
                const snapshot = await get(ref(db, `studentAds/${adId}`));
                if (!isCurrent) return;

                if (!snapshot.exists()) {
                    setLoading(false);
                    return;
                }

                const adData = snapshot.val();
                const isLive = adData?.status === 'live'
                    && (!adData.expirationDate || new Date(adData.expirationDate) > new Date());
                if (!isLive) {
                    setLoading(false);
                    return;
                }

                setAd({ id: adId, ...adData });
                setLoading(false);
            } catch (error) {
                console.error('Error fetching student ad:', error);
                if (isCurrent) {
                    setLoadError(true);
                    setLoading(false);
                }
            }
        };

        fetchAd();
        return () => {
            isCurrent = false;
        };
    }, [adId]);

    if (loading) {
        return (
            <main className="min-h-screen bg-background py-16">
                <div className="container text-center text-muted-foreground" role="status">
                    Chargement de l&apos;annonce...
                </div>
            </main>
        );
    }

    if (loadError || !ad) {
        return (
            <main className="min-h-screen bg-background py-16">
                <div className="container mx-auto max-w-xl text-center">
                    <h1 className="text-2xl font-bold text-foreground">
                        {loadError ? 'Impossible de charger cette annonce' : 'Cette annonce n’est plus disponible'}
                    </h1>
                    <Button asChild variant="outline" className="mt-6">
                        <Link href="/">
                            <ArrowLeft className="mr-2 h-4 w-4" />
                            Retour à l&apos;accueil
                        </Link>
                    </Button>
                </div>
            </main>
        );
    }

    const whatsappNumber = ad.whatsapp?.replace(/\D/g, '');

    return (
        <main className="min-h-screen bg-background py-8 md:py-14">
            <div className="container mx-auto max-w-5xl px-4">
                <Button asChild variant="ghost" className="mb-6">
                    <Link href="/">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Retour
                    </Link>
                </Button>

                <article className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
                    <div className="relative aspect-video overflow-hidden rounded-2xl bg-muted">
                        {ad.type === 'video' && ad.url ? (
                            <video
                                src={ad.url}
                                className="h-full w-full object-contain"
                                controls
                                playsInline
                            />
                        ) : ad.url ? (
                            <Image
                                src={ad.url}
                                alt={ad.title || 'Image de l’annonce'}
                                fill
                                sizes="(max-width: 768px) 100vw, 50vw"
                                className="object-contain"
                                priority
                            />
                        ) : (
                            <div className="flex h-full items-center justify-center text-muted-foreground">
                                Aucun média disponible
                            </div>
                        )}
                    </div>

                    <div className="py-1">
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">Sponsorisée</Badge>
                            {ad.category && <Badge variant="outline">{ad.category}</Badge>}
                        </div>
                        <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">
                            {ad.title}
                        </h1>
                        {ad.description && (
                            <p className="mt-4 whitespace-pre-line text-muted-foreground">
                                {ad.description}
                            </p>
                        )}

                        <div className="mt-6 flex flex-wrap gap-3">
                            {ad.link && (
                                <Button asChild>
                                    <a href={ad.link} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="mr-2 h-4 w-4" />
                                        Découvrir
                                    </a>
                                </Button>
                            )}
                            {whatsappNumber && whatsappNumber !== '0612345678' && (
                                <Button asChild variant="outline">
                                    <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer">
                                        <MessageCircle className="mr-2 h-4 w-4" />
                                        Contacter sur WhatsApp
                                    </a>
                                </Button>
                            )}
                        </div>
                    </div>
                </article>
            </div>
        </main>
    );
}
