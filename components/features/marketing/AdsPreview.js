import StudentAdBanner from '@/components/features/marketing/StudentAdBanner';

export default function AdsPreview({ ads }) {
    const ad = ads?.[0];
    if (!ad) return null;

    return (
        <section id="student-ads" className="py-12 md:py-20 bg-background">
            <div className="container">
                <div className="flex flex-col md:flex-row justify-between items-end mb-8 md:mb-12 gap-4">
                    <div className="max-w-2xl">
                        <h2 className="text-3xl font-bold tracking-tight text-foreground">Annonces sponsorisées</h2>
                    </div>
                </div>

                <div className="w-full">
                    <StudentAdBanner ad={ad} variant="banner" />
                </div>
            </div>
        </section>
    );
}
