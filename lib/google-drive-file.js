import { getAdminDb } from '@/lib/firebase-admin';

function extractFileId(url) {
    if (!url) return null;
    const match = url.match(/(?:drive\.google\.com\/file\/d\/|docs\.google\.com\/(?:presentation|document|spreadsheets|forms)\/d\/)([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
}

async function getAccessToken() {
    let refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
    if (!refreshToken) {
        const configSnap = await getAdminDb().ref('adminSettings/driveConfig').once('value');
        if (configSnap.exists()) refreshToken = configSnap.val().refreshToken;
    }
    if (!refreshToken) return null;

    const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: process.env.GOOGLE_CLIENT_ID,
            client_secret: process.env.GOOGLE_CLIENT_SECRET,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
        }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.access_token;
}

export async function getGoogleDriveFile(url, isDownload = false) {
    const fileId = extractFileId(url);
    if (!fileId) return { error: 'Not a Google file', status: 400 };

    const accessToken = await getAccessToken();
    if (!accessToken) return { error: 'Drive not configured', status: 500 };

    const metadataResponse = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}?fields=mimeType,name`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    let buffer;
    let contentType;
    let fileName = 'download';

    if (metadataResponse.ok) {
        const metadata = await metadataResponse.json();
        contentType = metadata.mimeType || 'application/octet-stream';
        fileName = metadata.name || 'download';

        const fileResponse = await fetch(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (fileResponse.ok) {
            buffer = await fileResponse.arrayBuffer();

            if (!isDownload && /docs\.google\.com\/document\/d\//.test(url)) {
                const exportUrl = url.replace(/\/(edit|view|copy).*$/, '/export?format=pdf');
                const exportResponse = await fetch(exportUrl, { redirect: 'follow' });
                if (exportResponse.ok) {
                    buffer = await exportResponse.arrayBuffer();
                    contentType = 'application/pdf';
                    if (!fileName.toLowerCase().endsWith('.pdf')) {
                        fileName = fileName.replace(/\.[^.]+$/, '') + '.pdf';
                    }
                }
            }
        }
    }

    if (!buffer) {
        const publicResponse = await fetch(
            `https://drive.google.com/uc?export=download&id=${fileId}`,
            { redirect: 'follow' }
        );
        if (!publicResponse.ok) return { error: 'File not found', status: 404 };

        buffer = await publicResponse.arrayBuffer();
        contentType = publicResponse.headers.get('content-type') || 'application/octet-stream';
        const contentDisposition = publicResponse.headers.get('content-disposition') || '';
        const fileNameMatch = contentDisposition.match(/filename="?([^";\n]+)"?/);
        if (fileNameMatch) fileName = fileNameMatch[1];
    }

    return { buffer, contentType, fileName };
}
