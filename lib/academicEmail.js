const STUDENT_EMAIL_SUFFIX = '@etu.uae.ac.ma';
const UAE_EMAIL_SUFFIX = '@uae.ac.ma';

export function classifyAcademicEmail(email = '') {
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedEmail.endsWith(STUDENT_EMAIL_SUFFIX)) {
        return 'student';
    }

    if (normalizedEmail.endsWith(UAE_EMAIL_SUFFIX)) {
        const username = normalizedEmail.slice(0, -UAE_EMAIL_SUFFIX.length);
        if (/^[a-z][0-9]{9}$/i.test(username)) {
            return 'student-alias';
        }

        const digitCount = (username.match(/[0-9]/g) || []).length;
        return digitCount > 2 ? 'invalid-professor' : 'professor';
    }

    return 'other';
}

export function isValidAcademicEmail(email = '') {
    const normalizedEmail = email.trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) &&
        ['student', 'professor'].includes(classifyAcademicEmail(normalizedEmail));
}

export function getAcademicEmailError(email) {
    const emailType = classifyAcademicEmail(email);
    if (emailType === 'student-alias') {
        return 'Cette adresse est un alias étudiant et n’est pas prise en charge pour le moment. Utilisez votre adresse @etu.uae.ac.ma.';
    }

    if (emailType === 'invalid-professor') {
        return 'Adresse e-mail de professeur invalide.';
    }

    return 'Utilisez votre adresse @etu.uae.ac.ma pour les étudiants ou @uae.ac.ma pour les professeurs.';
}

export function getAcademicEmailValidationError(email = '') {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
        return 'L’adresse e-mail est obligatoire.';
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return 'Saisissez une adresse e-mail valide.';
    }

    const emailType = classifyAcademicEmail(normalizedEmail);
    return emailType === 'student' || emailType === 'professor'
        ? ''
        : getAcademicEmailError(normalizedEmail);
}
