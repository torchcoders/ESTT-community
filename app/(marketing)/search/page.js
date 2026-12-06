'use client';

import React, { useState, useEffect, Suspense, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { db as staticDb } from '@/lib/data';
import { db, ref, get } from '@/lib/firebase';
import { Loader2, FileText, Search as SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ResourceCard from '@/components/features/resources/ResourceCard';

const SEARCHABLE_RESOURCE_FIELDS = [
    'title',
    'description',
    'professor',
    'module',
    'fullModuleName',
    'fileName',
    'docType',
    'type',
];

function normalizeSearchText(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function getSearchableResourceText(resource) {
    return SEARCHABLE_RESOURCE_FIELDS
        .map((field) => resource[field])
        .filter(Boolean)
        .join(' ');
}

function getEditDistance(first, second) {
    let previousRow = Array.from({ length: second.length + 1 }, (_, index) => index);

    for (let firstIndex = 1; firstIndex <= first.length; firstIndex++) {
        const currentRow = [firstIndex];
        for (let secondIndex = 1; secondIndex <= second.length; secondIndex++) {
            currentRow[secondIndex] = Math.min(
                currentRow[secondIndex - 1] + 1,
                previousRow[secondIndex] + 1,
                previousRow[secondIndex - 1] + (first[firstIndex - 1] === second[secondIndex - 1] ? 0 : 1),
            );
        }
        previousRow = currentRow;
    }

    return previousRow[second.length];
}

function getSearchSuggestion(searchTerm, resources) {
    const queryTerms = normalizeSearchText(searchTerm).match(/[a-z0-9]+/g) || [];
    if (!queryTerms.some((term) => term.length >= 4)) return '';

    const vocabulary = new Map();
    resources.forEach((resource) => {
        const originalText = getSearchableResourceText(resource);
        const words = originalText.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9]+/g) || [];
        words.forEach((word) => {
            const normalizedWord = normalizeSearchText(word);
            if (normalizedWord.length < 4) return;
            const existing = vocabulary.get(normalizedWord);
            vocabulary.set(normalizedWord, {
                display: existing?.display || word,
                count: (existing?.count || 0) + 1,
            });
        });
    });

    let changed = false;
    const suggestedTerms = queryTerms.map((term) => {
        if (term.length < 4 || vocabulary.has(term)) return term;

        const maxDistance = term.length >= 8 ? 2 : 1;
        let closestTerm = null;
        let closestDistance = maxDistance + 1;
        let closestCount = 0;

        for (const [candidate, details] of vocabulary) {
            if (Math.abs(candidate.length - term.length) > maxDistance) continue;
            const distance = getEditDistance(term, candidate);
            if (
                distance > 0 &&
                distance <= maxDistance &&
                (distance < closestDistance || (distance === closestDistance && details.count > closestCount))
            ) {
                closestTerm = details.display;
                closestDistance = distance;
                closestCount = details.count;
            }
        }

        if (!closestTerm) return term;
        changed = true;
        return closestTerm;
    });

    return changed ? suggestedTerms.join(' ') : '';
}

function SearchContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const { user, profile } = useAuth();
    const query = searchParams.get('q') || '';
    const userFiliere = profile?.filiere || '';
    const [results, setResults] = useState([]);
    const [suggestion, setSuggestion] = useState('');
    const [loading, setLoading] = useState(false);
    const [searchError, setSearchError] = useState('');
    const [searchInputValue, setSearchInputValue] = useState(query);
    const inputRef = useRef(null);
    const searchRequestId = useRef(0);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === '/' && document.activeElement !== inputRef.current) {
                e.preventDefault();
                inputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    useEffect(() => {
        setSearchInputValue(query);
        const searchTerm = normalizeSearchText(query.trim());
        const requestId = ++searchRequestId.current;

        if (!searchTerm) {
            setResults([]);
            setSuggestion('');
            setSearchError('');
            setLoading(false);
            return;
        }

        setLoading(true);
        setSuggestion('');
        setSearchError('');
        let cancelled = false;

        const performSearch = async () => {
            try {
                if (!db) {
                    throw new Error('La base de données est indisponible.');
                }

                const snapshot = await get(ref(db, 'resources'));
                const resourcesData = snapshot.exists() ? snapshot.val() : {};
                const allResources = Object.entries(resourcesData).flatMap(([key, value]) => {
                    if (!value || typeof value !== 'object') return [];
                    if (value.title || value.type || value.url || value.link || value.file) {
                        return [{ id: key, ...value }];
                    }

                    return Object.entries(value)
                        .filter(([, resource]) => resource && typeof resource === 'object')
                        .map(([id, resource]) => ({ id, ...resource }));
                });
                const searchableResources = allResources.filter((resource) => resource.unverified !== true);
                const matchedResources = searchableResources.filter((resource) =>
                    normalizeSearchText(getSearchableResourceText(resource)).includes(searchTerm)
                );
                let suggestionToShow = '';
                if (matchedResources.length === 0 && user) {
                    try {
                        const idToken = await user.getIdToken();
                        const response = await fetch('/api/search-suggestion', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${idToken}`,
                            },
                            body: JSON.stringify({ query: query.trim() }),
                        });
                        if (!response.ok) {
                            throw new Error(`AI suggestion request failed (${response.status}).`);
                        }
                        const data = await response.json();
                        suggestionToShow = typeof data.suggestion === 'string' ? data.suggestion : '';
                    } catch (error) {
                        console.warn('AI search suggestion unavailable; using the local fallback:', error);
                    }
                    if (!suggestionToShow) {
                        suggestionToShow = getSearchSuggestion(searchTerm, searchableResources);
                    }
                } else if (matchedResources.length === 0) {
                    suggestionToShow = getSearchSuggestion(searchTerm, searchableResources);
                }

                const orderedFields = [...staticDb.fields].sort((a, b) => {
                    if (a.id === userFiliere) return -1;
                    if (b.id === userFiliere) return 1;
                    return 0;
                });
                const groupedResults = orderedFields.map((field) => ({
                    ...field,
                    resources: matchedResources.filter((resource) => {
                        const resourceFields = [
                            resource.field,
                            ...(Array.isArray(resource.fields)
                                ? resource.fields.map((link) => typeof link === 'string' ? link : link?.fieldId)
                                : []),
                        ];
                        return resourceFields.includes(field.id);
                    }),
                }));

                if (!cancelled && requestId === searchRequestId.current) {
                    setResults(groupedResults);
                    setSuggestion(suggestionToShow);
                }
            } catch (error) {
                console.error('Error performing search:', error);
                if (!cancelled && requestId === searchRequestId.current) {
                    setResults([]);
                    setSuggestion('');
                    setSearchError('La recherche est momentanément indisponible. Veuillez réessayer.');
                }
            } finally {
                if (!cancelled && requestId === searchRequestId.current) {
                    setLoading(false);
                }
            }
        };

        performSearch();
        return () => {
            cancelled = true;
        };
    }, [query, user, userFiliere]);

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        if (searchInputValue.trim()) {
            router.push(`/search?q=${encodeURIComponent(searchInputValue.trim())}`);
        }
    };

    return (
        <main className="container py-12">
            <section className="mb-12 text-center">
                <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl mb-4">
                    Recherche
                </h1>

                <div className="max-w-3xl mx-auto relative mt-8">
                    <form onSubmit={handleSearchSubmit} className="relative group px-1 sm:px-0">
                        <div className="absolute left-6 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none group-focus-within:text-primary transition-colors z-10">
                            <SearchIcon className="h-5 w-5" />
                        </div>

                        <input
                            ref={inputRef}
                            type="text"
                            className="w-full h-14 sm:h-16 pl-14 sm:pl-16 pr-36 sm:pr-40 rounded-xl border border-border bg-card focus:border-primary/50 focus:outline-none transition-all text-base sm:text-lg placeholder:text-muted-foreground font-medium"
                            placeholder="Rechercher une ressource..."
                            value={searchInputValue}
                            onChange={(e) => setSearchInputValue(e.target.value)}
                            autoFocus
                        />

                        <div className="absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 flex items-center gap-3">
                            <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-md bg-muted border border-border text-[10px] font-bold text-muted-foreground pointer-events-none">
                                <span>Press</span>
                                <span className="bg-card px-1 border rounded shadow-sm">/</span>
                            </div>
                            <Button
                                type="submit"
                                className="h-9 sm:h-10 rounded-xl px-5 sm:px-6 font-bold text-xs"
                            >
                                Rechercher
                            </Button>
                        </div>
                    </form>
                </div>
            </section>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-20">
                    <Loader2 className="w-10 h-10 animate-spin text-primary mb-4" />
                    <p className="text-muted-foreground">Recherche en cours...</p>
                </div>
            ) : searchError ? (
                <div role="alert" className="text-center py-12 text-destructive">{searchError}</div>
            ) : query.trim() ? (
                <div className="space-y-10">
                    {suggestion && (
                        <p className="text-center text-muted-foreground">
                            Vouliez-vous dire{' '}
                            <button
                                type="button"
                                className="font-semibold text-primary underline underline-offset-4"
                                onClick={() => router.push(`/search?q=${encodeURIComponent(suggestion)}`)}
                            >
                                {suggestion}
                            </button>
                            {' ?'}
                        </p>
                    )}
                    {results.map((field) => (
                        <section key={field.id}>
                            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                                <FileText className="w-5 h-5 text-primary" />
                                {field.name}
                            </h2>
                            {field.resources.length === 0 ? (
                                <p className="text-muted-foreground py-3">Rien</p>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {field.resources.map((resource) => (
                                        <ResourceCard key={`${field.id}-${resource.id}`} resource={resource} />
                                    ))}
                                </div>
                            )}
                        </section>
                    ))}
                </div>
            ) : (
                <div className="text-center py-20">
                    <SearchIcon className="w-16 h-16 text-muted/30 mx-auto mb-4" />
                    <p className="text-xl text-muted-foreground">Entrez un terme pour rechercher des ressources</p>
                </div>
            )}
        </main>
    );
}

export default function SearchPage() {
    return (
        <Suspense fallback={
            <div className="container py-20 flex justify-center">
                <Loader2 className="w-10 h-10 animate-spin text-primary" />
            </div>
        }>
            <SearchContent />
        </Suspense>
    );
}
