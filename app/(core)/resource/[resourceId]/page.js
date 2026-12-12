'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { db, ref, get, set, push, update, remove, runTransaction, onValue, increment } from '@/lib/firebase';
import { db as staticDb } from '@/lib/data';
import { useAuth } from '@/context/AuthContext';
import { useDialog } from '@/context/DialogContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, FileText, Link as LinkIcon, Download, ExternalLink, User, Share2, MessageCircle, Send, X, Flag, AlertTriangle, Star, Eye, Globe, ListPlus, ChevronDown, Maximize2, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import ResourceCard from '@/components/features/resources/ResourceCard';
import StudentAdBanner from '@/components/features/marketing/StudentAdBanner';
import { getRandomLiveAd } from '@/lib/ad-constants';
import Link from 'next/link';
import Image from 'next/image';

const MODULE_NAMES_BY_ID = Object.values(staticDb.modules)
    .flat()
    .reduce((names, module) => {
        names[module.id] = module.name;
        return names;
    }, {});

const normalizeModuleName = (name) => typeof name === 'string'
    ? name.trim().replace(/\s+/g, ' ').toLowerCase()
    : '';

export default function ResourcePage() {
    const params = useParams();
    const router = useRouter();
    const { resourceId } = params;
    const { user, profile } = useAuth();
    const { showWarning, showError, showSuccess } = useDialog();

    const [resource, setResource] = useState(null);
    const [sponsoredAd, setSponsoredAd] = useState(null);
    const [relatedResources, setRelatedResources] = useState([]);
    const [isRelatedResourcesOpen, setIsRelatedResourcesOpen] = useState(false);
    const [isPreviewFullscreen, setIsPreviewFullscreen] = useState(false);
    const currentResourceCardRef = useRef(null);
    const [comments, setComments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [commentText, setCommentText] = useState('');
    const [replyTexts, setReplyTexts] = useState({});
    const [expandedReplies, setExpandedReplies] = useState({});
    const [submitting, setSubmitting] = useState(false);

    // Reporting state
    const [isReportDialogOpen, setIsReportDialogOpen] = useState(false);
    const [reportReason, setReportReason] = useState('spam');
    const [reportDetails, setReportDetails] = useState('');
    const [isSubmittingReport, setIsSubmittingReport] = useState(false);

    // Rating state (per-user rating + optional private review)
    const [userRating, setUserRating] = useState(0);
    const [userReview, setUserReview] = useState('');
    const [isLoadingRating, setIsLoadingRating] = useState(false);
    const [isSavingRating, setIsSavingRating] = useState(false);

    // View count state
    const [viewCount, setViewCount] = useState(null);

    // Favorites state
    const [isFavorite, setIsFavorite] = useState(false);
    const [isTogglingFavorite, setIsTogglingFavorite] = useState(false);

    // Preview availability for Google-hosted files
    const [previewAvailable, setPreviewAvailable] = useState(null);

    useEffect(() => {
        if (!isRelatedResourcesOpen) return;

        const frame = requestAnimationFrame(() => {
            currentResourceCardRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
                inline: 'center',
            });
        });

        return () => cancelAnimationFrame(frame);
    }, [isRelatedResourcesOpen, relatedResources, resourceId]);

    useEffect(() => {
        if (resourceId) {
            fetchResource();
            fetchComments();
            // Load persisted view count
            const loadViewCount = async () => {
                try {
                    const vcRef = ref(db, `resourceViews/${resourceId}/viewCount`);
                    const snap = await get(vcRef);
                    if (snap.exists()) setViewCount(snap.val());
                } catch {}
            };
            loadViewCount();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resourceId]);

    useEffect(() => {
        let cancelled = false;
        setSponsoredAd(null);

        const fetchSponsoredAd = async () => {
            if (!db) return;

            try {
                const snapshot = await get(ref(db, 'studentAds'));
                if (!cancelled) {
                    setSponsoredAd(snapshot.exists() ? getRandomLiveAd(snapshot.val()) : null);
                }
            } catch (fetchError) {
                console.error('Error fetching sponsored ad for resource page:', fetchError);
            }
        };

        fetchSponsoredAd();
        return () => {
            cancelled = true;
        };
    }, [resourceId]);

    useEffect(() => {
        if (resourceId && user) {
            fetchUserRating();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resourceId, user]);

    // Track views and notify Slack every 10 views milestone
    const hasTrackedView = useState(false);
    useEffect(() => {
        const trackView = async () => {
            if (!resource || hasTrackedView[0]) return;
            hasTrackedView[1](true);

            try {
                // Get user IP first for anonymous tracking/uniqueness
                let userIp = '127.0.0.1';
                try {
                    const ipRes = await fetch('/api/utils/ip');
                    if (ipRes.ok) {
                        const ipData = await ipRes.json();
                        userIp = ipData.ip;
                    }
                } catch (ipErr) {
                    console.error('Failed to fetch IP:', ipErr);
                }

                // 1. Fetch existing views to check for duplicates/abuse
                const viewsRef = ref(db, `resourceViews/${resourceId}/views`);
                const snapshot = await get(viewsRef);
                const allViews = snapshot.exists() ? Object.values(snapshot.val()) : [];

                // 2. Filter for views by the current user OR same IP (for anonymous) in the last hour
                const oneHourAgo = Date.now() - 3600000;
                const userId = user?.uid || 'anonymous';
                
                const recentUserView = allViews.find(v => {
                    // Match by UID if logged in
                    if (userId !== 'anonymous' && v.uid === userId) return v.viewedAt > oneHourAgo;
                    // Match by IP if anonymous (or cross-check IP for all)
                    return v.ip === userIp && v.viewedAt > oneHourAgo;
                });

                if (recentUserView) {
                    return;
                }

                // 3. Record this new view in Firebase
                const newViewRef = push(viewsRef);
                const viewData = {
                    uid: userId,
                    ip: userIp,
                    email: user?.email || 'anonymous',
                    name: userId === 'anonymous' 
                        ? `Anonyme (${userIp})`
                        : (profile?.displayName || `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() || user?.email || 'Étudiant'),
                    viewedAt: Date.now(),
                };
                await set(newViewRef, viewData);

                // 4. Increment persistent view counter atomically (never reset)
                const viewCountRef = ref(db, `resourceViews/${resourceId}/viewCount`);
                const txResult = await runTransaction(viewCountRef, (current) => (current || 0) + 1);
                if (txResult.committed) setViewCount(txResult.snapshot.val());

                // 5. Count total views in the current batch
                const updatedTotalViews = allViews.length + 1;

                // 5. Notify Slack only on every 10th view milestone
                if (updatedTotalViews >= 10) {
                    const latestBatch = [...allViews, viewData];
                    const last10 = latestBatch
                        .sort((a, b) => (b.viewedAt || 0) - (a.viewedAt || 0))
                        .slice(0, 10);

                    const { notifySlack, SLACK_CHANNELS } = await import('@/lib/slack');
                    await notifySlack(SLACK_CHANNELS.COMMUNITY, {
                        title: `🎯 Milestone : 10 nouvelles vues sur une ressource`,
                        resource: {
                            id: resource.id,
                            title: resource.title,
                            type: resource.type,
                        },
                        totalViews: updatedTotalViews,
                        last10Viewers: last10.map((v) => ({
                            name: v.name,
                            email: v.email,
                            ip: v.ip,
                            viewedAt: new Date(v.viewedAt).toLocaleString('fr-FR'),
                        })),
                    });

                    // Clear views after notification to reset counter to 0
                    await remove(viewsRef);
                }
            } catch (err) {
                console.error('Failed to track resource view or send Slack notification:', err);
            }
        };

        if (resource) {
            trackView();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resource, user, profile]);

    useEffect(() => {
        if (!user || !resourceId || !db) {
            setIsFavorite(false);
            return;
        }

        const favRef = ref(db, `userFavorites/${user.uid}/${resourceId}`);
        const unsubscribe = onValue(favRef, (snapshot) => {
            setIsFavorite(snapshot.exists());
        });

        return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, resourceId, db]);

    const fetchResource = async () => {
        setLoading(true);
        setError('');
        setResource(null);
        try {
            const resourceRef = ref(db, `resources/${resourceId}`);
            const snapshot = await get(resourceRef);

            if (snapshot.exists()) {
                const data = snapshot.val();
                // Check if verified - admins might view unverified via this link too, but general public shouldn't?
                // For now, we'll display it, assuming the link is shared only when approved or by admin.
                setResource({ id: resourceId, ...data });
            } else {
                setError('Ressource introuvable');
            }
        } catch (err) {
            console.error(err);
            setError('Erreur lors du chargement de la ressource');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!resource) {
            setRelatedResources([]);
            return;
        }

        let cancelled = false;
        const fetchRelatedResources = async () => {
            const linkedModuleIds = Array.from(new Set([
                ...(Array.isArray(resource.fields) ? resource.fields.map((field) => field.moduleId) : []),
            ].filter((moduleId) => typeof moduleId === 'string' && moduleId.length > 0)));
            const moduleId = typeof resource.moduleId === 'string' && resource.moduleId.length > 0
                ? resource.moduleId
                : linkedModuleIds.length === 1 ? linkedModuleIds[0] : null;
            const moduleName = normalizeModuleName(MODULE_NAMES_BY_ID[moduleId] || resource.fullModuleName);

            if (!moduleId) {
                setRelatedResources([]);
                return;
            }

            try {
                const resourcesSnapshot = await get(ref(db, 'resources'));
                const allResources = resourcesSnapshot.val() || {};

                const moduleResources = Object.entries(allResources)
                    .map(([id, data]) => ({ id, ...data }))
                    .filter((candidate) => {
                        if (candidate.unverified === true || !candidate.title) return false;
                        if (!(candidate.url || candidate.link || candidate.file)) return false;

                        const matchesModule = candidate.moduleId === moduleId ||
                            (Array.isArray(candidate.fields) && candidate.fields.some((field) => field.moduleId === moduleId));
                        if (!matchesModule) return false;

                        const candidateModuleName = normalizeModuleName(
                            MODULE_NAMES_BY_ID[candidate.moduleId] || candidate.fullModuleName
                        );
                        return !moduleName || !candidateModuleName || candidateModuleName === moduleName;
                    });

                if (!cancelled) setRelatedResources(moduleResources);
            } catch (err) {
                console.error('Error fetching resources from the same module:', err);
                if (!cancelled) setRelatedResources([]);
            }
        };

        fetchRelatedResources();
        return () => {
            cancelled = true;
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resource?.id]);

    const fetchComments = async () => {
        try {
            const commentsRef = ref(db, `resources/${resourceId}/comments`);
            const snapshot = await get(commentsRef);

            if (snapshot.exists()) {
                const commentsData = snapshot.val();
                const commentsList = [];

                // Convert comments object to array and organize with replies
                Object.entries(commentsData).forEach(([id, comment]) => {
                    commentsList.push({ id, ...comment });
                });

                // Sort by timestamp (newest first)
                commentsList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

                setComments(commentsList);
            } else {
                setComments([]);
            }
        } catch (err) {
            console.error('Error fetching comments:', err);
            setComments([]);
        }
    };

    const fetchUserRating = async () => {
        if (!user) return;
        try {
            setIsLoadingRating(true);
            const ratingRef = ref(db, `resources/${resourceId}/ratings/${user.uid}`);
            const snapshot = await get(ratingRef);
            if (snapshot.exists()) {
                const data = snapshot.val();
                setUserRating(data.rating || 0);
                setUserReview(data.review || '');
            } else {
                setUserRating(0);
                setUserReview('');
            }
        } catch (err) {
            console.error('Error fetching user rating:', err);
        } finally {
            setIsLoadingRating(false);
        }
    };



    const ensureProtocol = (url) => {
        if (!url) return '';
        if (url.startsWith('http://') || url.startsWith('https://')) {
            return url;
        }
        return `https://${url}`;
    };

    const getYouTubeEmbedUrl = (url) => {
        if (!url) return null;

        // Handle playlist
        const playlistMatch = url.match(/[?&]list=([^#\&\?]+)/);
        if (playlistMatch && playlistMatch[1]) {
            return `https://www.youtube.com/embed/videoseries?list=${playlistMatch[1]}`;
        }

        // Handle video
        const videoMatch = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
        if (videoMatch && videoMatch[1]) {
            return `https://www.youtube.com/embed/${videoMatch[1]}`;
        }

        return null;
    };

    const isGoogleHostedFile = (url) => {
        if (!url) return false;
        return /drive\.google\.com\/file\/d\//.test(url) || /docs\.google\.com\/(?:document|spreadsheets|presentation|forms)\/d\//.test(url);
    };

    const getGoogleWorkspaceEmbedUrl = (url) => {
        if (!url) return null;

        const docsMatch = url.match(/docs\.google\.com\/(?:document|spreadsheets|presentation|forms)\/d\/([a-zA-Z0-9_-]+)/);
        const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
        const fileId = (docsMatch && docsMatch[1]) || (driveMatch && driveMatch[1]);

        if (!fileId) return null;

        const proxyUrl = typeof window !== 'undefined'
            ? `${window.location.origin}/api/file-proxy?url=${encodeURIComponent(url)}`
            : `/api/file-proxy?url=${encodeURIComponent(url)}`;
        return `https://docs.google.com/gview?url=${encodeURIComponent(proxyUrl)}&embedded=true`;
    };

    const isPdfUrl = (url) => {
        if (!url) return false;
        // Check if URL contains .pdf (ignoring query params)
        try {
            const urlObj = new URL(url);
            return urlObj.pathname.toLowerCase().endsWith('.pdf');
        } catch {
            return url.toLowerCase().includes('.pdf');
        }
    };

    const getFieldName = (fieldCode) => {
        return fieldCode?.toUpperCase() || 'N/A';
    };

    const formatCommentDate = (timestamp) => {
        if (!timestamp) return '';
        const date = new Date(timestamp);
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'À l\'instant';
        if (diffMins < 60) return `Il y a ${diffMins}m`;
        if (diffHours < 24) return `Il y a ${diffHours}h`;
        if (diffDays < 7) return `Il y a ${diffDays}j`;
        return date.toLocaleDateString('fr-FR');
    };

    const getParentComments = () => {
        return comments.filter(comment => !comment.isReply);
    };

    const getReplies = (parentId) => {
        return comments.filter(comment => comment.parentId === parentId);
    };

    const handleAddComment = async () => {
        if (!user) {
            showWarning('Veuillez vous connecter pour commenter');
            return;
        }

        if (!commentText.trim()) {
            alert('Le commentaire ne peut pas être vide');
            return;
        }

        try {
            setSubmitting(true);
            const commentsRef = ref(db, `resources/${resourceId}/comments`);
            const newCommentRef = push(commentsRef);

            await set(newCommentRef, {
                text: commentText,
                authorId: user.uid,
                authorName: profile?.displayName || user.email || 'Anonyme',
                timestamp: Date.now(),
                isReply: false
            });

            setCommentText('');
            // Optionally refresh comments
            fetchComments();
        } catch (err) {
            console.error('Error posting comment:', err);
            showError('Erreur lors de la publication du commentaire');
        } finally {
            setSubmitting(false);
        }
    };

    const handleAddReply = async (parentId) => {
        if (!user) {
            showWarning('Veuillez vous connecter pour répondre');
            return;
        }

        const replyText = replyTexts[parentId];
        if (!replyText?.trim()) {
            showWarning('La réponse ne peut pas être vide');
            return;
        }

        try {
            setSubmitting(true);
            const commentsRef = ref(db, `resources/${resourceId}/comments`);
            const newReplyRef = push(commentsRef);

            await set(newReplyRef, {
                text: replyText,
                authorId: user.uid,
                authorName: profile?.displayName || user.email || 'Anonyme',
                timestamp: Date.now(),
                isReply: true,
                parentId: parentId
            });

            setReplyTexts(prev => ({ ...prev, [parentId]: '' }));
            setExpandedReplies(prev => ({ ...prev, [parentId]: false }));
            // Optionally refresh comments
            fetchComments();
        } catch (err) {
            console.error('Error posting reply:', err);
            showError('Erreur lors de la publication de la réponse');
        } finally {
            setSubmitting(false);
        }
    };

    const handleShare = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            showSuccess('Lien copié dans le presse-papiers !');
        } catch (err) {
            console.error('Failed to copy link: ', err);
            // Fallback for older browsers
            const textArea = document.createElement("textarea");
            textArea.value = window.location.href;
            document.body.appendChild(textArea);
            textArea.select();
            try {
                document.execCommand('copy');
                showSuccess('Lien copié dans le presse-papiers !');
            } catch (fallbackErr) {
                console.error('Fallback copy failed', fallbackErr);
            }
            document.body.removeChild(textArea);
        }
    };

    const handleReportSubmit = async () => {
        if (!user) {
            showWarning('Veuillez vous connecter pour signaler une ressource');
            return;
        }

        try {
            setIsSubmittingReport(true);
            const reportsRef = ref(db, 'reports');
            const newReportRef = push(reportsRef);

            let finalReason = reportReason;
            if (reportReason === 'other') {
                finalReason = `Autre: ${reportDetails}`;
            }

            await set(newReportRef, {
                resourceId: resourceId,
                resourceTitle: resource.title,
                reporterId: user.uid,
                reporterName: profile?.displayName || user.email || 'Anonyme',
                reason: finalReason,
                timestamp: Date.now(),
                status: 'pending'
            });

            setIsReportDialogOpen(false);
            setReportReason('spam');
            setReportDetails('');
            showSuccess('Signalement envoyé avec succès. Merci pour votre aide !');
        } catch (err) {
            console.error('Error submitting report:', err);
            showError('Erreur lors de lenvoi du signalement.');
        } finally {
            setIsSubmittingReport(false);
        }
    };

    const handleToggleFavorite = async () => {
        if (!user) {
            showWarning('Connectez-vous pour ajouter cette ressource à votre liste.');
            return;
        }

        try {
            setIsTogglingFavorite(true);
            const favRef = ref(db, `userFavorites/${user.uid}/${resourceId}`);

            if (isFavorite) {
                await remove(favRef);
                setIsFavorite(false);
            } else {
                await set(favRef, {
                    resourceId,
                    title: resource.title || '',
                    type: resource.type || '',
                    docType: resource.docType || '',
                    field: resource.field || null,
                    moduleId: resource.moduleId || resource.module || null,
                    semester: resource.semester || null,
                    professor: resource.professor || '',
                    createdAt: Date.now(),
                });
                setIsFavorite(true);
            }
        } catch (err) {
            console.error('Error toggling favorite:', err);
            showError('Erreur lors de la mise à jour de votre liste.');
        } finally {
            setIsTogglingFavorite(false);
        }
    };

    const handleSaveRating = async () => {
        if (!user) {
            showWarning('Veuillez vous connecter pour noter cette ressource');
            return;
        }

        if (!userRating || userRating < 1 || userRating > 5) {
            showWarning('Veuillez choisir une note entre 1 et 5 étoiles.');
            return;
        }

        try {
            setIsSavingRating(true);
            const ratingRef = ref(db, `resources/${resourceId}/ratings/${user.uid}`);
            const now = Date.now();

            await set(ratingRef, {
                rating: userRating,
                review: userReview || '',
                userId: user.uid,
                userName: profile?.displayName || user.email || 'Utilisateur',
                updatedAt: now,
                createdAt: now,
            });

            // Recompute average and count
            const allRatingsRef = ref(db, `resources/${resourceId}/ratings`);
            const snap = await get(allRatingsRef);

            let avg = userRating;
            let count = 1;

            if (snap.exists()) {
                const data = snap.val();
                const values = Object.values(data);
                count = values.length;
                avg = values.reduce((sum, r) => sum + (r.rating || 0), 0) / count;
            }

            const roundedAvg = Math.round(avg * 10) / 10;

            // Persist denormalized fields
            const resourceRef = ref(db, `resources/${resourceId}`);
            await update(resourceRef, {
                ratingAverage: roundedAvg,
                ratingCount: count,
            });

            // Update local resource state so UI reflects latest numbers
            setResource((prev) => prev ? { ...prev, ratingAverage: roundedAvg, ratingCount: count } : prev);

            showSuccess('Votre note a bien été enregistrée. Merci pour votre retour !');
        } catch (err) {
            console.error('Error saving rating:', err);
            showError('Erreur lors de lenregistrement de votre note.');
        } finally {
            setIsSavingRating(false);
        }
    };

    const getPreviewProxyUrl = (url) => {
        if (!url || !isGoogleHostedFile(url)) return null;
        return `/api/file-proxy?url=${encodeURIComponent(url)}`;
    };

    const getDownloadUrl = (url) => {
        if (isGoogleHostedFile(url)) {
            return `/api/file-proxy?download=1&url=${encodeURIComponent(url)}`;
        }
        return url;
    };

    const renderFullscreenButton = () => (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Ouvrir l’aperçu en plein écran"
            onClick={() => setIsPreviewFullscreen(true)}
            className="absolute right-3 top-3 z-10 gap-2 shadow-md"
        >
            <Maximize2 className="w-4 h-4" />
            <span className="hidden sm:inline">Plein écran</span>
        </Button>
    );

    useEffect(() => {
        const downloadUrl = ensureProtocol(resource?.url || resource?.link || resource?.file);
        const proxyUrl = getPreviewProxyUrl(downloadUrl);
        if (!proxyUrl) return;
        setPreviewAvailable(null);
        fetch(proxyUrl, { method: 'HEAD' })
            .then((res) => setPreviewAvailable(res.ok))
            .catch(() => setPreviewAvailable(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resource]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
        );
    }

    if (error || !resource) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-4">
                <p className="text-xl text-muted-foreground">{error || 'Introuvable'}</p>
                <Button asChild>
                    <Link href="/browse">Parcourir les ressources</Link>
                </Button>
            </div>
        );
    }

    const downloadUrl = ensureProtocol(resource.url || resource.link || resource.file);
    const currentResourceIndex = relatedResources.findIndex((item) => item.id === resourceId);
    const youtubePreviewUrl = getYouTubeEmbedUrl(downloadUrl);
    const workspacePreviewUrl = getGoogleWorkspaceEmbedUrl(downloadUrl);
    const fullscreenPreviewUrl = youtubePreviewUrl ||
        (isPdfUrl(downloadUrl)
            ? (isGoogleHostedFile(downloadUrl)
                ? (previewAvailable === false ? null : workspacePreviewUrl)
                : `https://docs.google.com/gview?url=${encodeURIComponent(downloadUrl)}&embedded=true`)
            : (previewAvailable === false ? null : workspacePreviewUrl));

    const getDirectDownloadUrl = () => {
        const url = isGoogleHostedFile(downloadUrl) ? getDownloadUrl(downloadUrl) : downloadUrl;
        return new URL(url, window.location.origin).toString();
    };

    const getAIResourceUrl = () => {
        return new URL(
            `/api/ai/resources/${encodeURIComponent(resourceId)}`,
            window.location.origin
        ).toString();
    };

    const getChatGPTUrl = () => {
        const aiResourceUrl = getAIResourceUrl();
        const resourceDetails = [
            resource.title && `Titre : ${resource.title}`,
            resource.type && `Type de ressource : ${resource.type}`,
            resource.docType && `Type de document : ${resource.docType}`,
            (resource.fullModuleName || resource.module) && `Module : ${resource.fullModuleName || resource.module}`,
            resource.semester && `Semestre : ${resource.semester}`,
            resource.professor && `Professeur : ${resource.professor}`,
            resource.description && `Description : ${resource.description}`,
        ].filter(Boolean);
        const prompt = [
            'Ouvre et lis la ressource avec l’URL API ci-dessous. Ne remplace pas cette URL par un lien de stockage direct.',
            ...resourceDetails,
            `URL de la ressource : ${aiResourceUrl}`,
            'Après lecture, réponds en français avec un bref aperçu indiquant la nature de la ressource, son module et son professeur s’ils sont fournis, son sujet principal et son nombre de pages si tu peux le déterminer. N’invente pas les informations absentes.',
            'Puis demande-moi ce que je souhaite faire et propose 2 à 4 options adaptées au contenu, par exemple expliquer une notion, résumer le cours, créer une fiche de révision, lancer un quiz interactif ou résoudre des exercices. Ne propose que les options pertinentes pour cette ressource.',
            'Si tu ne peux pas accéder à la ressource ou la lire, indique-le clairement et affiche exactement l’URL API ci-dessus dans un bloc de code. Demande-moi de copier cette URL dans la barre d’adresse de mon navigateur, d’appuyer sur Entrée, puis de télécharger le fichier et de le joindre dans cette conversation.',
        ].join('\n\n');
        const chatGptUrl = new URL('https://chatgpt.com/');
        chatGptUrl.searchParams.set('q', prompt);
        return chatGptUrl.toString();
    };

    const trackChatGPTUse = () => {
        if (!user || user.isAnonymous || !db) return;

        const usageUpdate = {
            uses: increment(1),
            lastUsed: Date.now(),
        };
        if (new URLSearchParams(window.location.search).get('from') === 'campaign') {
            usageUpdate.campaignUses = increment(1);
        }

        update(ref(db, `userActivity/${user.uid}/features/openWithChatGPT`), usageUpdate).catch((trackingError) => {
            console.error('[ResourcePage] Failed to track ChatGPT usage:', trackingError);
        });
    };

    const chatGptButtonContent = (
        <>
            <span className="flex items-center justify-center rounded-full bg-white p-1">
                <Image src="/assets/images/chatgpt_logo.svg" alt="" width={16} height={16} />
            </span>
            Ouvrir dans ChatGPT
        </>
    );

    const handleCopyDownloadLink = async () => {
        const directDownloadUrl = getDirectDownloadUrl();
        try {
            await navigator.clipboard.writeText(directDownloadUrl);
            showSuccess('Lien de téléchargement copié dans le presse-papiers !');
        } catch (error) {
            console.error('Failed to copy download link:', error);
            const textArea = document.createElement('textarea');
            textArea.value = directDownloadUrl;
            document.body.appendChild(textArea);
            textArea.select();
            try {
                if (!document.execCommand('copy')) {
                    throw new Error('Copy command was unsuccessful');
                }
                showSuccess('Lien de téléchargement copié dans le presse-papiers !');
            } catch (fallbackError) {
                console.error('Fallback copy failed:', fallbackError);
                showError('Impossible de copier le lien de téléchargement.');
            } finally {
                document.body.removeChild(textArea);
            }
        }
    };

    const handleDownload = async (e) => {
        e.preventDefault();
        const url = isGoogleHostedFile(downloadUrl) ? getDownloadUrl(downloadUrl) : downloadUrl;
        if (!isGoogleHostedFile(downloadUrl) && !isPdfUrl(downloadUrl)) {
            window.open(url, '_blank');
            return;
        }
        try {
            const res = await fetch(url);
            const buf = await res.arrayBuffer();
            const cd = res.headers.get('content-disposition') || '';
            const fnMatch = cd.match(/filename\*=UTF-8''([^;\n]+)/);
            const fileName = fnMatch ? decodeURIComponent(fnMatch[1]) : (resource.fileName || resource.title || 'download');
            const blob = new Blob([buf], { type: 'application/octet-stream' });
            const blobUrl = URL.createObjectURL(blob);
            const tmp = document.createElement('a');
            tmp.href = blobUrl;
            tmp.download = fileName;
            tmp.style.display = 'none';
            document.body.appendChild(tmp);
            tmp.click();
            setTimeout(() => {
                document.body.removeChild(tmp);
                URL.revokeObjectURL(blobUrl);
            }, 100);
        } catch (err) {
            console.error('Download failed:', err);
            const tmp = document.createElement('a');
            tmp.href = url;
            tmp.download = resource.fileName || resource.title || 'download';
            tmp.style.display = 'none';
            document.body.appendChild(tmp);
            tmp.click();
            document.body.removeChild(tmp);
        }
    };

    return (
        <main className="min-h-screen bg-muted/50 py-8 px-4">
            <div className="max-w-4xl mx-auto space-y-6">
                <div className="flex justify-between items-center w-full">
                    <Button variant="ghost" size="sm" onClick={() => router.back()}>
                        ← Retour
                    </Button>

                    <div className="flex items-center gap-1 sm:gap-2">
                        {user && (
                            <Button
                                variant={isFavorite ? 'default' : 'ghost'}
                                size="sm"
                                onClick={handleToggleFavorite}
                                disabled={isTogglingFavorite}
                                className={`gap-1 sm:gap-2 transition-colors ${!isFavorite ? 'text-muted-foreground hover:text-primary' : ''}`}
                            >
                                {isTogglingFavorite ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <ListPlus
                                        className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`}
                                    />
                                )}
                                <span className="hidden sm:inline">
                                    {isFavorite ? 'Ajouté à ma liste' : 'Ajouter à ma liste'}
                                </span>
                            </Button>
                        )}

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleCopyDownloadLink}
                            disabled={!downloadUrl}
                            title="Copier le lien"
                            aria-label="Copier le lien"
                            className="text-muted-foreground hover:text-primary gap-1 sm:gap-2 transition-colors"
                        >
                            <Copy className="w-4 h-4" />
                            <span className="hidden sm:inline">Copier le lien</span>
                        </Button>

                        <Button variant="ghost" size="sm" onClick={handleShare} className="text-muted-foreground hover:text-primary gap-1 sm:gap-2 transition-colors">
                            <Share2 className="w-4 h-4" />
                            <span className="hidden sm:inline">Partager</span>
                        </Button>

                        {user && (
                            <Dialog open={isReportDialogOpen} onOpenChange={setIsReportDialogOpen}>
                                <DialogTrigger asChild>
                                    <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive gap-2 transition-colors">
                                        <Flag className="w-4 h-4" />
                                        <span>Signaler</span>
                                    </Button>
                                </DialogTrigger>
                                <DialogContent className="sm:max-w-md">
                                    <DialogHeader>
                                        <DialogTitle className="flex items-center gap-2 text-destructive">
                                            <AlertTriangle className="w-5 h-5" />
                                            Signaler cette ressource
                                        </DialogTitle>
                                        <DialogDescription>
                                            Pourquoi signalez-vous &quot;{resource.title}&quot; ? Notre équipe examinera ce contenu.
                                        </DialogDescription>
                                    </DialogHeader>

                                    <div className="py-4">
                                        <RadioGroup value={reportReason} onValueChange={setReportReason} className="space-y-3">
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="spam" id="spam" />
                                                <Label htmlFor="spam">Spam ou contenu promotionnel</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="inappropriate" id="inappropriate" />
                                                <Label htmlFor="inappropriate">Contenu inapproprié ou offensant</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="copyright" id="copyright" />
                                                <Label htmlFor="copyright">Violation des droits d&apos;auteur</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="irrelevant" id="irrelevant" />
                                                <Label htmlFor="irrelevant">Document hors sujet ou incorrect</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="broken_link" id="broken_link" />
                                                <Label htmlFor="broken_link">Le lien est cassé ou introuvable</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="other" id="other" />
                                                <Label htmlFor="other">Autre raison</Label>
                                            </div>
                                        </RadioGroup>

                                        {reportReason === 'other' && (
                                            <div className="mt-4">
                                                <Label htmlFor="details" className="mb-2 block text-sm">Précisez votre raison</Label>
                                                <Textarea
                                                    id="details"
                                                    placeholder="Décrivez le problème..."
                                                    value={reportDetails}
                                                    onChange={(e) => setReportDetails(e.target.value)}
                                                    className="min-h-[80px]"
                                                />
                                            </div>
                                        )}
                                    </div>
                                    <DialogFooter>
                                        <Button variant="outline" onClick={() => setIsReportDialogOpen(false)} disabled={isSubmittingReport}>
                                            Annuler
                                        </Button>
                                        <Button variant="destructive" onClick={handleReportSubmit} disabled={isSubmittingReport || (reportReason === 'other' && !reportDetails.trim())}>
                                            {isSubmittingReport ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                                            Envoyer le signalement
                                        </Button>
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>
                        )}
                    </div>
                </div>

                <Card className="shadow-sm border-0 rounded-2xl overflow-hidden">
                    <CardHeader className="pb-4">
                        <div className="space-y-4">
                            <div>
                                <div className="flex flex-wrap gap-2 mb-3">
                                    <Badge variant="outline" className="text-xs">
                                        {resource.type.toUpperCase()}
                                    </Badge>
                                    {resource.docType && (
                                        <Badge variant="secondary" className="text-xs">
                                            {resource.docType}
                                        </Badge>
                                    )}
                                </div>
                                <CardTitle className="text-2xl font-bold mb-2">
                                    {resource.title}
                                </CardTitle>
                                <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                                    {resource.professor && (
                                        <span>Prof. {resource.professor}</span>
                                    )}
                                    {resource.createdAt && (
                                        <span>{new Date(resource.createdAt).toLocaleDateString('fr-FR')}</span>
                                    )}
                                    {viewCount !== null && (
                                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                            <Eye className="w-3 h-3" />
                                            {viewCount.toLocaleString('fr-FR')} vue{viewCount > 1 ? 's' : ''}
                                        </span>
                                    )}
                                    {resource.ratingAverage && resource.ratingCount > 0 && (
                                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                            <div className="flex items-center gap-0.5">
                                                {[1, 2, 3, 4, 5].map((value) => (
                                                    <Star
                                                        key={value}
                                                        className={`w-3 h-3 ${value <= Math.round(resource.ratingAverage) ? 'text-yellow-500 fill-yellow-500' : 'text-muted-foreground'}`}
                                                    />
                                                ))}
                                            </div>
                                            <span className="ml-1">
                                                {Math.round(resource.ratingAverage * 10) / 10} ({resource.ratingCount})
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                            {relatedResources.length > 1 && currentResourceIndex !== -1 && (
                                <section className="border-t pt-4" aria-label="Navigation dans le module">
                                    <button
                                        type="button"
                                        aria-expanded={isRelatedResourcesOpen}
                                        aria-controls="module-resource-list"
                                        onClick={() => setIsRelatedResourcesOpen((isOpen) => !isOpen)}
                                        className="flex w-full items-center justify-between gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="min-w-0">
                                            <span className="block text-sm font-semibold">Ressources du module</span>
                                            <span className="block text-xs text-muted-foreground">
                                                {currentResourceIndex + 1} sur {relatedResources.length} · Faites défiler pour parcourir
                                            </span>
                                        </span>
                                        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isRelatedResourcesOpen ? 'rotate-180' : ''}`} />
                                    </button>
                                    {isRelatedResourcesOpen && (
                                        <div
                                            id="module-resource-list"
                                            role="list"
                                            aria-label="Ressources de ce module"
                                            className="no-scrollbar mt-3 flex w-full snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-3"
                                        >
                                            {relatedResources.map((item) => {
                                                const isCurrent = item.id === resourceId;
                                                return (
                                                    <div
                                                        key={item.id}
                                                        ref={isCurrent ? currentResourceCardRef : null}
                                                        role="listitem"
                                                        className="w-52 shrink-0 snap-center sm:w-56"
                                                    >
                                                        <ResourceCard
                                                            resource={item}
                                                            showFullTitle
                                                            isCurrent={isCurrent}
                                                            compact
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </section>
                            )}
                        </div>
                    </CardHeader>

                    <CardContent className="py-6 space-y-6">
                        {resource.description && (
                            <div className="text-sm text-foreground leading-relaxed">
                                {resource.description}
                            </div>
                        )}

                        {getYouTubeEmbedUrl(downloadUrl) && (
                            <div className="relative aspect-video w-full rounded-lg overflow-hidden border shadow-sm">
                                {fullscreenPreviewUrl && renderFullscreenButton()}
                                <iframe
                                    width="100%"
                                    height="100%"
                                    src={getYouTubeEmbedUrl(downloadUrl)}
                                    title="YouTube video player"
                                    frameBorder="0"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                ></iframe>
                            </div>
                        )}

                        {!getYouTubeEmbedUrl(downloadUrl) && isPdfUrl(downloadUrl) && (
                            <div className="relative w-full h-[60vh] sm:h-[600px] md:h-[700px] rounded-xl overflow-hidden border shadow-sm bg-muted transition-all hover:shadow-md">
                                {isGoogleHostedFile(downloadUrl) ? (
                                    previewAvailable === false ? (
                                        <div className="h-full flex flex-col items-center justify-center p-6 text-center">
                                            <FileText className="w-12 h-12 mb-3 text-muted-foreground" />
                                            <p className="mb-4 text-muted-foreground">Aperçu non disponible — Téléchargez le fichier</p>
                                            <Button asChild className="gap-2">
                                                <a href={getDownloadUrl(downloadUrl)}>
                                                    <Download className="w-4 h-4" />
                                                    Télécharger
                                                </a>
                                            </Button>
                                        </div>
                                    ) : (
                                        <>
                                            {fullscreenPreviewUrl && renderFullscreenButton()}
                                            <iframe
                                                width="100%"
                                                height="100%"
                                                src={getGoogleWorkspaceEmbedUrl(downloadUrl)}
                                                title="PDF viewer"
                                                frameBorder="0"
                                                allowFullScreen
                                            ></iframe>
                                        </>
                                    )
                                ) : (
                                    <>
                                        {fullscreenPreviewUrl && renderFullscreenButton()}
                                        <iframe
                                            width="100%"
                                            height="100%"
                                            src={`https://docs.google.com/gview?url=${encodeURIComponent(downloadUrl)}&embedded=true`}
                                            title="PDF viewer"
                                            frameBorder="0"
                                            allowFullScreen
                                        ></iframe>
                                    </>
                                )}
                            </div>
                        )}

                        {!getYouTubeEmbedUrl(downloadUrl) && !isPdfUrl(downloadUrl) && getGoogleWorkspaceEmbedUrl(downloadUrl) && (
                            previewAvailable === false ? (
                                <div className="border rounded-xl p-5 sm:p-6 bg-muted hover:bg-muted/80 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 sm:gap-4 shadow-sm hover:shadow-md">
                                    <div className="flex items-start sm:items-center gap-4 w-full sm:w-auto">
                                        <div className="p-3 bg-primary/10 rounded-full text-primary shrink-0 mt-1 sm:mt-0">
                                            <FileText className="w-6 h-6" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <h4 className="font-semibold text-foreground mb-1 text-base sm:text-lg">{resource.title}</h4>
                                            <p className="text-sm text-muted-foreground">Aperçu non disponible — Téléchargez le fichier</p>
                                        </div>
                                    </div>
                                    <Button asChild className="w-full sm:w-auto shrink-0 gap-2 font-medium">
                                        <a href={getDownloadUrl(downloadUrl)}>
                                            <Download className="w-4 h-4" />
                                            Télécharger
                                        </a>
                                    </Button>
                                </div>
                            ) : (
                                <div className="relative w-full h-[60vh] sm:h-[600px] md:h-[700px] rounded-xl overflow-hidden border shadow-sm bg-muted transition-all hover:shadow-md">
                                    {fullscreenPreviewUrl && renderFullscreenButton()}
                                    <iframe
                                        width="100%"
                                        height="100%"
                                        src={getGoogleWorkspaceEmbedUrl(downloadUrl)}
                                        title="Google Workspace viewer"
                                        frameBorder="0"
                                        allowFullScreen
                                    ></iframe>
                                </div>
                            )
                        )}

                        {/* Fallback for generic links (Not YouTube, Not PDF, Not Google Workspace) */}
                        {downloadUrl && !getYouTubeEmbedUrl(downloadUrl) && !isPdfUrl(downloadUrl) && !getGoogleWorkspaceEmbedUrl(downloadUrl) && resource.type === 'link' && (
                            <div className="border rounded-xl p-5 sm:p-6 bg-muted hover:bg-muted/80 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 sm:gap-4 shadow-sm hover:shadow-md mt-6">
                                <div className="flex items-start sm:items-center gap-4 w-full sm:w-auto">
                                    <div className="p-3 bg-primary/10 rounded-full text-primary shrink-0 mt-1 sm:mt-0">
                                        <LinkIcon className="w-6 h-6" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h4 className="font-semibold text-foreground mb-1 text-base sm:text-lg">Lien externe</h4>
                                        <p className="text-sm text-muted-foreground truncate w-full max-w-[200px] xs:max-w-xs sm:max-w-sm md:max-w-md">
                                            {downloadUrl}
                                        </p>
                                    </div>
                                </div>
                                <Button asChild className="w-full sm:w-auto shrink-0 gap-2 font-medium">
                                    <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="w-4 h-4" />
                                        Visiter le site
                                    </a>
                                </Button>
                            </div>
                        )}

                        {/* Interactive HTML page preview box */}
                        {downloadUrl && !getYouTubeEmbedUrl(downloadUrl) && !isPdfUrl(downloadUrl) && !getGoogleWorkspaceEmbedUrl(downloadUrl) && resource.type === 'html' && (
                            <div className="border rounded-xl p-5 sm:p-6 bg-muted hover:bg-muted/80 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 sm:gap-4 shadow-sm hover:shadow-md mt-6">
                                <div className="flex items-start sm:items-center gap-4 w-full sm:w-auto">
                                    <div className="p-3 bg-primary/10 rounded-full text-primary shrink-0 mt-1 sm:mt-0">
                                        <Globe className="w-6 h-6" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h4 className="font-semibold text-foreground mb-1 text-base sm:text-lg">Page HTML Interactive</h4>
                                        <p className="text-sm text-muted-foreground truncate w-full max-w-[200px] xs:max-w-xs sm:max-w-sm md:max-w-md">
                                            {resource.fileName || 'page.html'}
                                        </p>
                                    </div>
                                </div>
                                <Button asChild className="w-full sm:w-auto shrink-0 gap-2 font-medium">
                                    <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="w-4 h-4" />
                                        Ouvrir la page
                                    </a>
                                </Button>
                            </div>
                        )}

                        {((resource.fields && resource.fields.length > 0) || resource.field) && (
                            <div className="border-t pt-4">
                                <p className="text-xs font-semibold text-muted-foreground mb-3">Filières</p>
                                <div className="flex flex-wrap gap-2">
                                    {resource.field && (
                                        <Badge variant="secondary">
                                            {getFieldName(resource.field)}
                                        </Badge>
                                    )}
                                    {resource.fields?.map((f, idx) => (
                                        <Badge key={idx} variant="outline">
                                            {getFieldName(f.fieldId)}
                                        </Badge>
                                    ))}
                                </div>
                            </div>
                        )}
                    </CardContent>

                    <CardFooter className="py-4 border-t flex flex-wrap gap-4 justify-between items-center">
                        <Button className="gap-2 flex-1 sm:flex-none cursor-pointer" onClick={handleDownload}>
                            <Download className="w-4 h-4" />
                            Télécharger
                        </Button>
                        <Button
                            asChild={Boolean(downloadUrl)}
                            variant="outline"
                            className="gap-2 flex-1 sm:flex-none bg-white text-black hover:bg-gray-100 dark:bg-white dark:text-black dark:hover:bg-gray-100"
                            disabled={!downloadUrl}
                        >
                            {downloadUrl ? (
                                <a href={getChatGPTUrl()} target="_blank" rel="noopener noreferrer" onClick={trackChatGPTUse}>
                                    {chatGptButtonContent}
                                </a>
                            ) : chatGptButtonContent}
                        </Button>
                    </CardFooter>
                </Card>

                {fullscreenPreviewUrl && (
                    <Dialog open={isPreviewFullscreen} onOpenChange={setIsPreviewFullscreen}>
                        <DialogContent
                            className="!fixed !left-0 !top-0 !h-[100dvh] !w-screen !max-w-none !translate-x-0 !translate-y-0 !gap-0 !rounded-none !border-0 !p-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
                            overlayClassName="bg-black/90"
                        >
                            <DialogTitle className="sr-only">Aperçu en plein écran</DialogTitle>
                            <DialogDescription className="sr-only">
                                Aperçu agrandi de la ressource, sans quitter cette page.
                            </DialogDescription>
                            <div className="flex min-w-0 items-center border-b px-4 py-3 pr-14">
                                <span className="truncate text-sm font-medium">{resource.title}</span>
                            </div>
                            <div className="min-h-0 bg-black">
                                <iframe
                                    src={fullscreenPreviewUrl}
                                    title={`Aperçu de ${resource.title}`}
                                    className="h-full w-full border-0"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                />
                            </div>
                        </DialogContent>
                    </Dialog>
                )}

                {/* Comments Section */}
                <Card className="shadow-md">
                    <CardHeader className="border-b pb-4">
                        <CardTitle className="text-lg flex items-center gap-2">
                            <MessageCircle className="w-4 h-4" />
                            Commentaires
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="py-4 space-y-6">
                        {/* Comment Form */}
                        {user ? (
                            <div className="border rounded-lg p-4 bg-muted">
                                <Textarea
                                    placeholder="Partagez votre avis..."
                                    value={commentText}
                                    onChange={(e) => setCommentText(e.target.value)}
                                    className="mb-3 min-h-20 text-sm"
                                />
                                <Button
                                    onClick={handleAddComment}
                                    disabled={submitting || !commentText.trim()}
                                    size="sm"
                                    className="gap-2"
                                >
                                    <Send className="w-3 h-3" />
                                    Publier
                                </Button>
                            </div>
                        ) : (
                            <div className="text-center py-4 text-sm text-muted-foreground">
                                <Link href="/login" className="text-primary font-semibold hover:underline">
                                    Connectez-vous
                                </Link>
                                {' '}pour commenter
                            </div>
                        )}

                        <div className="border-t pt-4">
                            {comments.length === 0 && (
                                <p className="text-center text-muted-foreground text-sm py-6">Aucun commentaire pour l&apos;instant.</p>
                            )}
                            {comments.length > 0 && (
                                <div className="space-y-4">
                                    {getParentComments().map((comment) => (
                                        <div key={comment.id} className="space-y-4">
                                            {/* Parent Comment */}
                                            <div className="border rounded-lg p-3 bg-muted">
                                                <div className="flex items-start gap-3">
                                                    <div className="flex-shrink-0">
                                                        <User className="w-4 h-4 text-muted-foreground" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 mb-2">
                                                            <span className="font-semibold text-sm">{comment.authorName}</span>
                                                            <span className="text-xs text-muted-foreground">{formatCommentDate(comment.timestamp)}</span>
                                                        </div>
                                                        <p className="text-sm text-foreground mb-2">{comment.text}</p>
                                                        {user && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="text-xs h-auto p-0 text-primary hover:bg-transparent"
                                                                onClick={() => setExpandedReplies(prev => ({ ...prev, [comment.id]: !prev[comment.id] }))}
                                                            >
                                                                Répondre
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Reply Form */}
                                            {expandedReplies[comment.id] && user && (
                                                <div className="ml-6 border rounded-lg p-3 bg-muted">
                                                    <Textarea
                                                        placeholder="Votre réponse..."
                                                        value={replyTexts[comment.id] || ''}
                                                        onChange={(e) => setReplyTexts(prev => ({ ...prev, [comment.id]: e.target.value }))}
                                                        className="mb-2 min-h-16 text-sm"
                                                    />
                                                    <div className="flex gap-2">
                                                        <Button
                                                            onClick={() => handleAddReply(comment.id)}
                                                            disabled={submitting || !(replyTexts[comment.id]?.trim())}
                                                            size="sm"
                                                            className="gap-2"
                                                        >
                                                            <Send className="w-3 h-3" />
                                                            Répondre
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setExpandedReplies(prev => ({ ...prev, [comment.id]: false }))}
                                                        >
                                                            <X className="w-3 h-3" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Replies */}
                                            {getReplies(comment.id).length > 0 && (
                                                <div className="ml-6 space-y-2 border-l px-3">
                                                    {getReplies(comment.id).map((reply) => (
                                                        <div key={reply.id} className="bg-muted rounded p-3 text-xs">
                                                            <div className="flex items-start gap-2">
                                                                <User className="w-3 h-3 text-muted-foreground flex-shrink-0 mt-0.5" />
                                                                <div className="flex-1 min-w-0">
                                                                    <div className="flex items-center gap-2 mb-1">
                                                                        <span className="font-semibold text-xs">{reply.authorName}</span>
                                                                        <span className="text-muted-foreground">{formatCommentDate(reply.timestamp)}</span>
                                                                    </div>
                                                                    <p className="text-foreground">{reply.text}</p>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>

                {/* User rating input (bottom of page) */}
                <Card className="shadow-sm">
                    <CardHeader className="border-b pb-3">
                        <CardTitle className="text-base">
                            Note de la ressource
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="py-4 space-y-3">
                        <p className="text-xs text-muted-foreground">
                            Ta note s&apos;affiche en moyenne d&apos;étoiles pour tout le monde, mais ton commentaire écrit reste privé pour les admins.
                        </p>
                        {user ? (
                            <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                    {[1, 2, 3, 4, 5].map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            className="focus:outline-none"
                                            onClick={() => setUserRating(value)}
                                            disabled={isSavingRating}
                                        >
                                            <Star
                                                className={`w-6 h-6 ${
                                                    value <= userRating
                                                        ? 'text-yellow-500 fill-yellow-500'
                                                        : 'text-muted-foreground'
                                                }`}
                                            />
                                        </button>
                                    ))}
                                    {isLoadingRating && (
                                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground ml-2" />
                                    )}
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="user-review" className="text-xs text-muted-foreground">
                                        Avis (optionnel, uniquement pour les admins)
                                    </Label>
                                    <Textarea
                                        id="user-review"
                                        value={userReview}
                                        onChange={(e) => setUserReview(e.target.value)}
                                        rows={2}
                                        className="text-sm"
                                        placeholder="Partage plus de détails avec l'équipe (problèmes, qualité, suggestions...)."
                                        disabled={isSavingRating}
                                    />
                                </div>
                                <Button
                                    size="sm"
                                    className="gap-2"
                                    onClick={handleSaveRating}
                                    disabled={isSavingRating || !userRating}
                                >
                                    {isSavingRating && (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                    )}
                                    Enregistrer ma note
                                </Button>
                            </div>
                        ) : (
                            <p className="text-xs text-muted-foreground">
                                <Link href="/login" className="text-primary font-semibold hover:underline">
                                    Connecte-toi
                                </Link>{' '}
                                pour noter cette ressource.
                            </p>
                        )}
                    </CardContent>
                </Card>

                <StudentAdBanner ad={sponsoredAd} variant="banner" />
            </div>
        </main>
    );
}
