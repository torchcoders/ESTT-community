'use client';

import { useState, useEffect } from 'react';
import { db as staticDb } from '@/lib/data';
import { db as firebaseDb, ref, get } from '@/lib/firebase';
import Hero from '@/components/features/marketing/Hero';
import AnnouncementCarousel from '@/components/features/marketing/AnnouncementCarousel';
import ProgramBanners from '@/components/features/marketing/ProgramBanners';
import SiteStats from '@/components/features/marketing/SiteStats';
import ClubsPreview from '@/components/features/marketing/ClubsPreview';
import AdsPreview from '@/components/features/marketing/AdsPreview';
import LatestActivity from '@/components/features/marketing/LatestActivity';
import StructuredData from '@/components/layout/StructuredData';
import { getRandomLiveAd, getRandomLiveAds } from '@/lib/ad-constants';

export default function AppHome() {
    const [stats, setStats] = useState({
        resources: 0,
        contributions: 0,
        modules: 0
    });
    const [, setAllResources] = useState([]);
    const [clubs, setClubs] = useState([]);
    const [loadingClubs, setLoadingClubs] = useState(true);
    const [announcements, setAnnouncements] = useState([]);
    const [currentSlide, setCurrentSlide] = useState(0);
    const [, setLoadingAnnouncements] = useState(true);
    const [studentAds, setStudentAds] = useState([]);
    const [, setLoadingAds] = useState(true);

    useEffect(() => {
        if (!firebaseDb) return;

        const fetchData = async () => {
            try {
                const resourcesRef = ref(firebaseDb, 'resources');
                const resourcesSnap = await get(resourcesRef);

                const resourcesData = resourcesSnap.val() || {};
                const resourcesList = Object.entries(resourcesData).map(([id, res]) => ({
                    id,
                    ...res,
                    type: 'resource'
                }));

                setAllResources(resourcesList);

                let verifiedCount = 0;
                let pendingCount = 0;

                resourcesList.forEach(resource => {
                    if (resource.unverified === true) {
                        pendingCount++;
                    } else {
                        verifiedCount++;
                    }
                });

                const totalModules = Object.keys(staticDb.modules).reduce((sum, key) => {
                    return sum + staticDb.modules[key].length;
                }, 0);

                setStats({
                    resources: verifiedCount,
                    contributions: pendingCount,
                    modules: totalModules
                });

                const clubsRef = ref(firebaseDb, 'clubs');
                const clubsSnap = await get(clubsRef);
                let allClubs = [];
                if (clubsSnap.exists()) {
                    const clubsData = clubsSnap.val();
                    allClubs = Object.entries(clubsData)
                        .map(([id, data]) => ({ id, ...data }))
                        .filter(club => club.verified);

                    setClubs(allClubs.slice(0, 3));
                }
                setLoadingClubs(false);

                const clubPostsRef = ref(firebaseDb, 'clubPosts');
                const clubPostsSnap = await get(clubPostsRef);

                let allAnnouncements = [];
                if (clubPostsSnap.exists()) {
                    const allPostsData = clubPostsSnap.val();
                    Object.entries(allPostsData).forEach(([clubId, posts]) => {
                        const clubInfo = allClubs.find(c => c.id === clubId);
                        Object.entries(posts).forEach(([postId, post]) => {
                            if (['announcement', 'activity'].includes(post.type)) {
                                allAnnouncements.push({
                                    id: postId,
                                    clubId,
                                    clubName: clubInfo?.name || 'Club',
                                    clubLogo: clubInfo?.logo,
                                    themeColor: clubInfo?.themeColor,
                                    ...post
                                });
                            }
                        });
                    });
                }

                const adminAnnSnap = await get(ref(firebaseDb, 'adminAnnouncements'));
                if (adminAnnSnap.exists()) {
                    const adminData = adminAnnSnap.val();
                    Object.entries(adminData).forEach(([id, ann]) => {
                        allAnnouncements.push({
                            id,
                            clubName: 'EST Tétouan',
                            clubLogo: 'https://fnaiedociknutdxoezhn.supabase.co/storage/v1/object/public/resources/info.png',
                            themeColor: '#3b82f6',
                            ...ann,
                            isAdmin: true
                        });
                    });
                }

                allAnnouncements.sort((a, b) => b.createdAt - a.createdAt);

                const adsRef = ref(firebaseDb, 'studentAds');
                const adsSnap = await get(adsRef);
                const adsData = adsSnap.exists() ? adsSnap.val() : {};
                const selectedAd = getRandomLiveAd(adsData);
                const carouselAds = getRandomLiveAds(adsData, 3);
                setStudentAds(selectedAd ? [selectedAd] : []);
                setLoadingAds(false);

                const adSlides = carouselAds.map(ad => ({
                    id: ad.id,
                    title: ad.title,
                    content: ad.description,
                    imageUrl: ad.url,
                    themeColor: '#10b981',
                    isAd: true,
                    link: ad.link,
                    createdAt: new Date(ad.createdAt).getTime()
                }));

                const announcementsWithImages = allAnnouncements.filter(post => post.imageUrl);
                const announcementsWithoutImages = allAnnouncements.filter(post => !post.imageUrl);
                const regularSlides = [...announcementsWithImages, ...announcementsWithoutImages]
                    .slice(0, 10 - adSlides.length);
                setAnnouncements([...regularSlides, ...adSlides].sort((a, b) => b.createdAt - a.createdAt));

                setLoadingAnnouncements(false);
            } catch (error) {
                console.error('Error fetching data:', error);
                setLoadingClubs(false);
                setLoadingAnnouncements(false);
                setLoadingAds(false);
            }
        };

        fetchData();
    }, []);


    useEffect(() => {
        if (announcements.length <= 1) return;

        const interval = setInterval(() => {
            setCurrentSlide((prev) => (prev + 1) % announcements.length);
        }, 6000);

        return () => clearInterval(interval);
    }, [announcements.length]);

    const nextSlide = () => {
        setCurrentSlide((prev) => (prev + 1) % announcements.length);
    };

    const prevSlide = () => {
        setCurrentSlide((prev) => (prev - 1 + announcements.length) % announcements.length);
    };

    return (
        <main className="min-h-screen app-optimized">
            <StructuredData data={{
                "@context": "https://schema.org",
                "@type": "EducationalOrganization",
                "name": "EST Tétouan Community App",
                "url": "https://estt.ma/app",
                "logo": "https://estt.ma/favicon.ico",
                "description": "Version optimisée pour mobile de la plateforme collaborative EST Tétouan Community",
            }} />

            <div className="mobile-app-wrapper">
                <Hero stats={stats} />

                <AnnouncementCarousel
                    announcements={announcements}
                    currentSlide={currentSlide}
                    setCurrentSlide={setCurrentSlide}
                    nextSlide={nextSlide}
                    prevSlide={prevSlide}
                />

                <ProgramBanners />

                <SiteStats stats={stats} />

                <ClubsPreview clubs={clubs} loading={loadingClubs} />

                <AdsPreview ads={studentAds} />

                <LatestActivity />
            </div>

            <style jsx global>{`
                /* Native App Optimization for /app route */
                .app-optimized {
                    background-color: #ffffff;
                }

                .dark .app-optimized {
                    background-color: hsl(222.2 84% 4.9%);
                }

                @media (max-width: 640px) {
                    .app-optimized section {
                        padding-top: 3rem !important;
                        padding-bottom: 3rem !important;
                    }

                    .app-optimized #hero {
                        padding-top: 4rem !important;
                        padding-bottom: 3rem !important;
                    }

                    .app-optimized h1 {
                        font-size: 2.25rem !important;
                        line-height: 1.1 !important;
                        letter-spacing: -0.02em !important;
                    }

                    .app-optimized h2 {
                        font-size: 1.75rem !important;
                        line-height: 1.2 !important;
                    }

                    .app-optimized .container {
                        padding-left: 1.25rem !important;
                        padding-right: 1.25rem !important;
                    }

                    /* Make cards feel more like app elements */
                    .app-optimized .rounded-3xl {
                        border-radius: 1.5rem !important;
                    }

                    .app-optimized .rounded-2xl {
                        border-radius: 1rem !important;
                    }

                    /* Tighten up spacing between sections */
                    .app-optimized section + section {
                        border-top: 1px solid #f1f5f9;
                    }

                    /* Improved search bar for mobile */
                    .app-optimized .max-w-2xl.mt-10 {
                        margin-top: 1.5rem !important;
                    }
                }
            `}</style>
        </main>
    );
}
