'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useDialog } from '@/context/DialogContext';
import { db as staticDb } from '@/lib/data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, UserPlus, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { getProgramForFiliere } from '@/lib/academicProgression';
import { classifyAcademicEmail, getAcademicEmailError, getAcademicEmailValidationError, isValidAcademicEmail } from '@/lib/academicEmail';


export default function SignupPage() {
    const searchParams = useSearchParams();
    const { showSuccess, showConfirm } = useDialog();

    const { signUp, sendVerification } = useAuth();
    const [formData, setFormData] = useState({
        email: '',
        password: '',
        firstName: '',
        lastName: '',
        filiere: '',
        startYear: ''
    });
    const [acceptedTerms, setAcceptedTerms] = useState(false);
    const [isProfessor, setIsProfessor] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [touchedFields, setTouchedFields] = useState({});
    const [showLoginPrompt, setShowLoginPrompt] = useState(false);
    const [message, setMessage] = useState('');

    const [loading, setLoading] = useState(false);

    useEffect(() => {
        const emailParam = searchParams.get('email');
        if (emailParam) {
            setFormData(prev => ({
                ...prev,
                email: emailParam
            }));
        }
    }, [searchParams]);


    const now = new Date();
    const maxYear = (now.getMonth() + 1 >= 9) ? now.getFullYear() : now.getFullYear() - 1;
    const years = Array.from({ length: Math.max(1, maxYear - 2023) }, (_, i) => (maxYear - i).toString());
    const signupEmailType = classifyAcademicEmail(formData.email);
    const firstNameIsValid = formData.firstName.trim().length > 0;
    const lastNameIsValid = formData.lastName.trim().length > 0;
    const signupEmailIsValid = isValidAcademicEmail(formData.email) &&
        isProfessor === (signupEmailType === 'professor');
    const passwordIsValid = formData.password.length >= 6;
    const emailValidationError = getAcademicEmailValidationError(formData.email) ||
        (isValidAcademicEmail(formData.email) && !signupEmailIsValid
            ? (isProfessor
                ? 'Les professeurs doivent utiliser une adresse @uae.ac.ma sans plus de deux chiffres dans le nom.'
                : 'Cochez « Êtes-vous professeur ? » pour continuer avec cette adresse.')
            : '');
    const passwordValidationError = passwordIsValid
        ? ''
        : (formData.password.length === 0
            ? 'Le mot de passe est obligatoire.'
            : 'Le mot de passe doit contenir au moins 6 caractères.');
    const isSignupFormValid = firstNameIsValid &&
        lastNameIsValid &&
        signupEmailIsValid &&
        passwordIsValid &&
        (isProfessor || (Boolean(formData.filiere) && Boolean(formData.startYear))) &&
        acceptedTerms;
    const markFieldTouched = (field) => {
        setTouchedFields((previous) => ({ ...previous, [field]: true }));
    };
    useEffect(() => {
        setIsProfessor(classifyAcademicEmail(formData.email) === 'professor');
    }, [formData.email]);

    const handleChange = (name, value) => {
        setFormData(prev => ({
            ...prev,
            [name]: value
        }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!acceptedTerms) {
            setMessage('Vous devez accepter les conditions d\'utilisation et la politique de confidentialité.');
            return;
        }

        setMessage('');
        setShowLoginPrompt(false);


        const email = formData.email.trim().toLowerCase();
        const emailType = classifyAcademicEmail(email);
        if (emailType === 'student-alias') {
            setMessage(getAcademicEmailError(email));
            return;
        }

        if (emailType === 'professor' && !isProfessor) {
            setMessage('Cochez « Êtes-vous professeur ? » pour continuer avec cette adresse.');
            return;
        }

        if (isProfessor && emailType !== 'professor') {
            setMessage(emailType === 'invalid-professor'
                ? getAcademicEmailError(email)
                : 'Les professeurs doivent utiliser une adresse @uae.ac.ma valide.');
            return;
        }

        if (emailType !== 'student' && emailType !== 'professor') {
            setMessage(getAcademicEmailError(email));
            return;
        }

        if (formData.password.length < 6) {
            setMessage('Le mot de passe doit contenir au moins 6 caractères.');
            return;
        }

        if (isProfessor) {
            const confirmed = await showConfirm(
                'Le site est actuellement optimisé pour les étudiants. Nous travaillons encore sur une mise à jour importante pour intégrer les fonctionnalités destinées aux professeurs. Pour le moment, votre compte sera traité comme un compte étudiant.',
                {
                    type: 'info',
                    title: 'Compte professeur',
                    confirmLabel: 'Continuer',
                    cancelLabel: 'Annuler'
                }
            );
            if (!confirmed) return;
        }

        setLoading(true);

        try {
            // Create user in Auth
            const userCred = await signUp(email, formData.password);
            const user = userCred.user;

            // Save user profile in Realtime DB
            const { db } = await import('@/lib/firebase');
            const { ref, set } = await import('firebase/database');

            const filiere = isProfessor ? 'prof' : formData.filiere;
            const startYear = isProfessor ? maxYear.toString() : formData.startYear;
            const program = isProfessor ? 'dut' : getProgramForFiliere(filiere);
            await set(ref(db, `users/${user.uid}`), {
                email,
                firstName: formData.firstName,
                lastName: formData.lastName,
                filiere,
                startYear,
                promotionYear: startYear,
                program,
                ...(program === 'dut' ? { dutPromotionYear: startYear } : {}),
                ...(isProfessor ? { role: 'prof' } : {}),
                createdAt: Date.now()
            });

            // Send verification email
            await sendVerification(user);

            // Send welcome email via API
            try {
                const { welcomeEmail } = await import('@/lib/email-templates');
                const html = welcomeEmail(formData.firstName);

                await fetch('/api/send-email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        to: email,
                        subject: 'Bienvenue sur ESTT Community !',
                        html: html
                    })
                });
            } catch (err) {
                console.error("Failed to send welcome email:", err);
            }

            // Check for a pending QR reward claim
            try {
                const { get, update: dbUpdate } = await import('firebase/database');
                const encodedEmail = email.replace(/\./g, ',');
                const claimSnap = await get(ref(db, `qrClaims/${encodedEmail}`));

                if (claimSnap.exists()) {
                    const claim = claimSnap.val();
                    if (claim.status === 'pending' && claim.reward) {
                        const rewardStr = claim.reward;
                        let days = 30;
                        if (rewardStr.includes('month')) {
                            days = (parseInt(rewardStr.split('_')[1]) || 1) * 30;
                        } else if (rewardStr.includes('day')) {
                            days = parseInt(rewardStr.split('_')[1]) || 30;
                        }
                        const expiresAt = Date.now() + (days * 24 * 60 * 60 * 1000);

                        // Apply subscription to new user profile
                        await dbUpdate(ref(db, `users/${user.uid}`), {
                            subscription: {
                                type: rewardStr,
                                expiresAt: expiresAt
                            }
                        });

                        // Mark claim as applied
                        await dbUpdate(ref(db, `qrClaims/${encodedEmail}`), {
                            status: 'applied',
                            appliedAt: Date.now(),
                            appliedToUid: user.uid
                        });

                        const formatReward = (r) => {
                            if (r.includes('month')) return `ESTTPlus+ (${r.split('_')[1].replace('month', ' Mois')})`;
                            if (r.includes('day')) return `ESTTPlus+ (${r.split('_')[1].replace('day', ' Jours')})`;
                            return 'ESTTPlus+';
                        };

                        showSuccess(`Félicitations ! Votre récompense réservée ${formatReward(rewardStr)} a été liée à votre nouveau compte !`, { title: 'Récompense Activée !' });
                    }
                }
            } catch (err) {
                console.error("Failed to apply QR reward:", err);
                // Non-blocking: don't fail signup if reward application fails
            }

            setMessage('Compte créé ! Un email de vérification a été envoyé à votre adresse académique. Veuillez vérifier votre boîte de réception avant de vous connecter.');
        } catch (error) {
            console.error(error);
            if (['auth/email-already-in-use', 'auth/credential-already-in-use'].includes(error.code)) {
                setMessage('Cette adresse e-mail est déjà associée à un compte. Connectez-vous ou réinitialisez votre mot de passe si nécessaire.');
                setShowLoginPrompt(true);
            } else {
                setMessage(error.message || 'Erreur lors de la création du compte.');
            }
        } finally {
            setLoading(false);
        }
    };

    const isSuccess = message.includes('créé') || message.includes('succès') || message.includes('réussie');

    return (
        <main className="container py-12 flex items-center justify-center min-h-[calc(100vh-100px)]">
            <Card className="w-full max-w-2xl shadow-xl border-muted-foreground/10">
                <CardHeader className="space-y-1 text-center border-b pb-8">
                    <div className="flex justify-center mb-4">
                        <div className="p-3 bg-primary/10 rounded-full text-primary">
                            <UserPlus className="w-8 h-8" />
                        </div>
                    </div>
                    <CardTitle className="text-3xl font-bold">Créer un compte</CardTitle>
                    <CardDescription>
                        Rejoignez la communauté ESTT pour partager et accéder aux ressources
                    </CardDescription>
                </CardHeader>
                <CardContent className="pt-8">
                    {message && (
                        <Alert variant={isSuccess ? "default" : "destructive"} className={cn("mb-6", isSuccess ? "border-green-500 bg-green-50 text-green-700" : "")}>
                            {isSuccess ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <AlertCircle className="h-4 w-4" />}
                            <AlertDescription className="font-medium">
                                {message}
                                {showLoginPrompt && (
                                    <>
                                        {' '}
                                        <Link
                                            href={`/login?email=${encodeURIComponent(formData.email.trim())}`}
                                            className="font-semibold underline underline-offset-2"
                                        >
                                            Se connecter
                                        </Link>
                                    </>
                                )}
                            </AlertDescription>
                        </Alert>
                    )}

                    {isSuccess ? (
                        <div className="flex flex-col items-center gap-6 py-8">
                            <div className="p-4 bg-green-100 rounded-full text-green-600">
                                <CheckCircle2 className="w-12 h-12" />
                            </div>
                            <div className="text-center space-y-2">
                                <h3 className="text-xl font-bold">Vérifiez votre boîte mail</h3>
                                <p className="text-muted-foreground">Un lien de vérification a été envoyé à <strong>{formData.email}</strong>.</p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-4 w-full">
                                <Button className="flex-grow h-12 text-lg" asChild>
                                    <Link href="/">Retour à l&apos;accueil</Link>
                                </Button>
                                <Button variant="outline" className="flex-grow h-12 text-lg" asChild>
                                    <Link href="/login">Se connecter</Link>
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <Label htmlFor="firstName">Prénom</Label>
                                    <Input
                                        id="firstName"
                                        placeholder="Ahmed"
                                        value={formData.firstName}
                                        onChange={(e) => handleChange('firstName', e.target.value)}
                                        onBlur={() => markFieldTouched('firstName')}
                                        required
                                        disabled={loading}
                                        aria-invalid={Boolean(touchedFields.firstName && !firstNameIsValid)}
                                        className={firstNameIsValid ? 'border-green-500 focus-visible:ring-green-500' : (touchedFields.firstName ? 'border-red-500 focus-visible:ring-red-500' : '')}
                                    />
                                    {touchedFields.firstName && !firstNameIsValid && (
                                        <p className="text-sm text-red-600" role="alert">Le prénom est obligatoire.</p>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="lastName">Nom</Label>
                                    <Input
                                        id="lastName"
                                        placeholder="Alami"
                                        value={formData.lastName}
                                        onChange={(e) => handleChange('lastName', e.target.value)}
                                        onBlur={() => markFieldTouched('lastName')}
                                        required
                                        disabled={loading}
                                        aria-invalid={Boolean(touchedFields.lastName && !lastNameIsValid)}
                                        className={lastNameIsValid ? 'border-green-500 focus-visible:ring-green-500' : (touchedFields.lastName ? 'border-red-500 focus-visible:ring-red-500' : '')}
                                    />
                                    {touchedFields.lastName && !lastNameIsValid && (
                                        <p className="text-sm text-red-600" role="alert">Le nom est obligatoire.</p>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="email">Adresse email académique</Label>
                                <Input
                                    id="email"
                                    type="email"
                                    placeholder="prenom.nom@etu.uae.ac.ma"
                                    value={formData.email}
                                    onChange={(e) => {
                                        handleChange('email', e.target.value);
                                        setMessage('');
                                        setShowLoginPrompt(false);
                                    }}
                                    onBlur={() => markFieldTouched('email')}
                                    required
                                    disabled={loading}
                                    aria-invalid={Boolean(touchedFields.email && !signupEmailIsValid)}
                                    className={signupEmailIsValid ? 'border-green-500 focus-visible:ring-green-500' : (touchedFields.email ? 'border-red-500 focus-visible:ring-red-500' : '')}
                                />
                                {touchedFields.email && emailValidationError && (
                                    <p className="text-sm text-red-600" role="alert">{emailValidationError}</p>
                                )}
                                <p className="text-[10px] text-muted-foreground">
                                    {isProfessor
                                        ? 'Utilisez votre adresse professeur @uae.ac.ma.'
                                        : 'Utilisez votre adresse étudiante @etu.uae.ac.ma.'}
                                </p>
                            </div>

                            {signupEmailType !== 'student' && (
                                <div className="flex items-center space-x-2">
                                    <Checkbox
                                        id="professor"
                                        checked={isProfessor}
                                        onCheckedChange={setIsProfessor}
                                        disabled={loading}
                                    />
                                    <Label htmlFor="professor" className="text-sm font-normal">
                                        Êtes-vous professeur ?
                                    </Label>
                                </div>
                            )}

                            <div className="space-y-2">
                                <Label htmlFor="password">Mot de passe</Label>
                                <div className="relative">
                                    <Input
                                        id="password"
                                        type={showPassword ? 'text' : 'password'}
                                        placeholder="Au moins 6 caractères"
                                        value={formData.password}
                                        onChange={(e) => handleChange('password', e.target.value)}
                                        onBlur={() => markFieldTouched('password')}
                                        required
                                        disabled={loading}
                                        aria-invalid={Boolean(touchedFields.password && !passwordIsValid)}
                                        className={`pr-10 ${passwordIsValid ? 'border-green-500 focus-visible:ring-green-500' : (touchedFields.password ? 'border-red-500 focus-visible:ring-red-500' : '')}`}
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="absolute right-0 top-0 h-10 w-10 text-muted-foreground hover:bg-transparent"
                                        onClick={() => setShowPassword((visible) => !visible)}
                                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                        aria-pressed={showPassword}
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </Button>
                                </div>
                                {touchedFields.password && passwordValidationError && (
                                    <p className="text-sm text-red-600" role="alert">{passwordValidationError}</p>
                                )}
                                <p className="text-[10px] text-muted-foreground">
                                    Pas forcément le mot de passe de l’e-mail académique
                                </p>
                            </div>

                            {!isProfessor && <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <Label htmlFor="filiere">Filière</Label>
                                    <Select
                                        value={formData.filiere}
                                        onValueChange={(v) => handleChange('filiere', v)}
                                        onOpenChange={(open) => {
                                            if (!open) markFieldTouched('filiere');
                                        }}
                                        required
                                        disabled={loading}
                                    >
                                        <SelectTrigger
                                            id="filiere"
                                            aria-invalid={Boolean(touchedFields.filiere && !formData.filiere)}
                                            className={formData.filiere ? 'border-green-500 focus:ring-green-500' : (touchedFields.filiere ? 'border-red-500 focus:ring-red-500' : '')}
                                        >
                                            <SelectValue placeholder="Sélectionnez..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {staticDb.fields.map((f) => (
                                                <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    {touchedFields.filiere && !formData.filiere && (
                                        <p className="text-sm text-red-600" role="alert">Sélectionnez une filière.</p>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="startYear">Année de promotion</Label>
                                    <Select
                                        value={formData.startYear}
                                        onValueChange={(v) => handleChange('startYear', v)}
                                        onOpenChange={(open) => {
                                            if (!open) markFieldTouched('startYear');
                                        }}
                                        required
                                        disabled={loading}
                                    >
                                        <SelectTrigger
                                            id="startYear"
                                            aria-invalid={Boolean(touchedFields.startYear && !formData.startYear)}
                                            className={formData.startYear ? 'border-green-500 focus:ring-green-500' : (touchedFields.startYear ? 'border-red-500 focus:ring-red-500' : '')}
                                        >
                                            <SelectValue placeholder="Sélectionnez..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {years.map((year) => (
                                                <SelectItem key={year} value={year}>{year}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    {touchedFields.startYear && !formData.startYear && (
                                        <p className="text-sm text-red-600" role="alert">Sélectionnez une année de promotion.</p>
                                    )}
                                </div>
                            </div>}

                            <div className="flex items-center space-x-2 py-4">
                                <Checkbox 
                                    id="terms" 
                                    checked={acceptedTerms} 
                                    onCheckedChange={setAcceptedTerms} 
                                />
                                <Label 
                                    htmlFor="terms" 
                                    className="text-sm text-muted-foreground font-normal leading-tight peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                                >
                                    J&apos;accepte les <Link href="/terms" target="_blank" className="text-primary font-medium hover:underline">Conditions d&apos;utilisation</Link> et la <Link href="/privacy" target="_blank" className="text-primary font-medium hover:underline">Politique de confidentialité</Link>.
                                </Label>
                            </div>

                            <Button type="submit" className="w-full h-12 text-lg font-medium shadow-sm transition-all hover:shadow-md" disabled={!isSignupFormValid || loading}>

                                {loading ? (
                                    <>
                                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                                        Création du compte...
                                    </>
                                ) : (
                                    'Créer un compte'
                                )}
                            </Button>
                        </form>
                    )}
                </CardContent>
                <CardFooter className="flex justify-center border-t py-6 bg-muted/20">
                    <p className="text-sm text-muted-foreground">
                        Vous avez déjà un compte ?{' '}
                        <Link href="/login" className="text-primary font-semibold hover:underline">
                            Se connecter
                        </Link>
                    </p>
                </CardFooter>
            </Card>
        </main>
    );
}
