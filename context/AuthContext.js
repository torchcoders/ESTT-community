'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signInAnonymously,
    linkWithCredential,
    EmailAuthProvider,
    signOut as firebaseSignOut,
    sendEmailVerification,
    GoogleAuthProvider
} from 'firebase/auth';
import { auth, db, ref, onValue, get, update } from '@/lib/firebase';
import { classifyAcademicEmail, getAcademicEmailError } from '@/lib/academicEmail';

const AuthContext = createContext({});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!auth || !db) return;

        let unsubscribeProfile = null;

        const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
            if (user) {
                if (unsubscribeProfile) unsubscribeProfile();
                setUser(user);
                // Fetch profile data from Realtime Database
                const profileRef = ref(db, `users/${user.uid}`);
                unsubscribeProfile = onValue(profileRef, (snapshot) => {
                    if (snapshot.exists()) {
                        const nextProfile = snapshot.val();
                        setProfile(nextProfile);

                        if (nextProfile?.banned === true) {
                            if (nextProfile.bannedUntil && nextProfile.bannedUntil <= Date.now()) {
                                update(profileRef, {
                                    banned: null,
                                    banReason: null,
                                    bannedAt: null,
                                    bannedUntil: null,
                                    bannedBy: null,
                                }).catch((error) => console.error('Failed to clear expired ban:', error));
                            } else {
                                firebaseSignOut(auth).catch((error) => console.error('Failed to sign out banned user:', error));
                            }
                        }
                    } else {
                        setProfile(null);
                    }
                    setLoading(false);
                }, (error) => {
                    console.error("Error fetching profile:", error);
                    setLoading(false);
                });
            } else {
                try {
                    await signInAnonymously(auth);
                } catch (error) {
                    console.error('Anonymous sign-in failed:', error);
                    setUser(null);
                    setProfile(null);
                    setLoading(false);
                }
            }
        });

        return () => {
            unsubscribeAuth();
            if (unsubscribeProfile) unsubscribeProfile();
        };
    }, []);


    const signIn = async (email, password) => {
        const credential = await signInWithEmailAndPassword(auth, email, password);
        const profileRef = ref(db, `users/${credential.user.uid}`);
        const profileSnap = await get(profileRef);
        const nextProfile = profileSnap.val();

        if (nextProfile?.banned === true) {
            if (nextProfile.bannedUntil && nextProfile.bannedUntil <= Date.now()) {
                await update(profileRef, {
                    banned: null,
                    banReason: null,
                    bannedAt: null,
                    bannedUntil: null,
                    bannedBy: null,
                });
            } else {
                await firebaseSignOut(auth);
                throw new Error(nextProfile.banReason ? `Compte banni : ${nextProfile.banReason}` : 'Votre compte est banni.');
            }
        }

        return credential;
    };

    const signUp = (email, password) => {
        if (auth.currentUser?.isAnonymous) {
            const credential = EmailAuthProvider.credential(email, password);
            return linkWithCredential(auth.currentUser, credential);
        }
        return createUserWithEmailAndPassword(auth, email, password);
    };

    const signOut = () => {
        return firebaseSignOut(auth);
    };

    const sendVerification = (user) => {
        return sendEmailVerification(user);
    };

    const signInWithGoogle = async (beforeProfessorSignup) => {
        const { signInWithPopup } = await import('firebase/auth');
        const { googleProvider, get, set } = await import('@/lib/firebase');

        try {
            const result = await signInWithPopup(auth, googleProvider);
            const user = result.user;

            // Get Google Access Token if we need to interact with Google APIs
            const credential = GoogleAuthProvider.credentialFromResult(result);
            const accessToken = credential?.accessToken;

            const email = user.email.toLowerCase();

            const emailType = classifyAcademicEmail(email);
            if (emailType !== 'student' && emailType !== 'professor') {
                await firebaseSignOut(auth);
                throw new Error(emailType === 'student-alias'
                    ? getAcademicEmailError(email)
                    : 'Utilisez @etu.uae.ac.ma pour les étudiants ou @uae.ac.ma pour les professeurs.');
            }

            // Check if profile exists, if not create one
            const userRef = ref(db, `users/${user.uid}`);
            const profileSnap = await get(userRef);

            if (!profileSnap.exists()) {
                if (emailType === 'professor' && beforeProfessorSignup) {
                    const confirmed = await beforeProfessorSignup({ email, emailType, isNewUser: true });
                    if (!confirmed) {
                        await firebaseSignOut(auth);
                        const error = new Error('Professor account creation cancelled.');
                        error.code = 'auth/professor-signup-cancelled';
                        throw error;
                    }
                }

                const nameParts = user.displayName ? user.displayName.split(' ') : ['Étudiant', 'ESTT'];
                const academicYear = new Date().getFullYear() - (new Date().getMonth() < 8 ? 1 : 0);
                await set(userRef, {
                    email: email,
                    firstName: nameParts[0] || 'Étudiant',
                    lastName: nameParts.slice(1).join(' ') || 'ESTT',
                    createdAt: Date.now(),
                    filiere: emailType === 'professor' ? 'prof' : 'À compléter',
                    startYear: academicYear.toString(),
                    promotionYear: academicYear.toString(),
                    program: 'dut',
                    ...(emailType === 'professor'
                        ? { role: 'prof', dutPromotionYear: academicYear.toString() }
                        : {})
                });
            } else {
                const nextProfile = profileSnap.val();
                if (nextProfile?.banned === true) {
                    if (nextProfile.bannedUntil && nextProfile.bannedUntil <= Date.now()) {
                        await update(userRef, {
                            banned: null,
                            banReason: null,
                            bannedAt: null,
                            bannedUntil: null,
                            bannedBy: null,
                        });
                    } else {
                        await firebaseSignOut(auth);
                        throw new Error(nextProfile.banReason ? `Compte banni : ${nextProfile.banReason}` : 'Votre compte est banni.');
                    }
                }
            }

            return { ...result, accessToken };
        } catch (error) {
            console.error("Google Sign-In Error:", error);
            throw error;
        }
    };

    return (
        <AuthContext.Provider value={{ user, profile, loading, signIn, signUp, signInWithGoogle, signOut, sendVerification }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};
