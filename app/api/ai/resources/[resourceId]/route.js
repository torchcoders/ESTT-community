import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { getGoogleDriveFile } from '@/lib/google-drive-file';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SUPABASE_RESOURCE_ORIGIN = 'https://fnaiedociknutdxoezhn.supabase.co';
const SUPABASE_RESOURCE_PATH = '/storage/v1/object/public/resources/';

function getInlineFileName(resource, fileUrl) {
    const urlFileName = new URL(fileUrl).pathname.split('/').pop();
    return (resource.fileName || urlFileName || resource.title || 'resource')
        .replace(/[\\/\r\n]/g, '_');
}

function createFileResponse(buffer, contentType, fileName) {
    const safeContentType = contentType?.toLowerCase().includes('text/html')
        ? 'text/plain; charset=utf-8'
        : (contentType || 'application/octet-stream');
    const encodedName = encodeURIComponent(fileName).replace(/'/g, '%27');

    return new NextResponse(buffer, {
        headers: {
            'Content-Type': safeContentType,
            'Content-Disposition': `inline; filename*=UTF-8''${encodedName}`,
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

export async function GET(_request, { params }) {
    try {
        const resourceSnapshot = await getAdminDb().ref(`resources/${params.resourceId}`).once('value');
        if (!resourceSnapshot.exists()) {
            return NextResponse.json({ error: 'Resource not found' }, { status: 404 });
        }

        const resource = resourceSnapshot.val();
        const fileUrl = resource.url || resource.link || resource.file;
        if (typeof fileUrl !== 'string' || !fileUrl) {
            return NextResponse.json({ error: 'Resource has no file URL' }, { status: 404 });
        }

        let parsedUrl;
        try {
            parsedUrl = new URL(fileUrl);
        } catch {
            return NextResponse.json({ error: 'Invalid resource URL' }, { status: 400 });
        }

        if (parsedUrl.protocol !== 'https:') {
            return NextResponse.json({ error: 'Only HTTPS resources are supported' }, { status: 400 });
        }

        if (parsedUrl.hostname === 'drive.google.com' || parsedUrl.hostname === 'docs.google.com') {
            const file = await getGoogleDriveFile(fileUrl);
            if (file.error) {
                return NextResponse.json({ error: file.error }, { status: file.status });
            }
            return createFileResponse(
                file.buffer,
                file.contentType,
                getInlineFileName({ ...resource, fileName: resource.fileName || file.fileName }, fileUrl)
            );
        }

        if (
            parsedUrl.origin === SUPABASE_RESOURCE_ORIGIN &&
            parsedUrl.pathname.startsWith(SUPABASE_RESOURCE_PATH)
        ) {
            const response = await fetch(parsedUrl);
            if (!response.ok) {
                return NextResponse.json({ error: 'Resource file could not be fetched' }, { status: 502 });
            }

            return createFileResponse(
                await response.arrayBuffer(),
                response.headers.get('content-type'),
                getInlineFileName(resource, fileUrl)
            );
        }

        return NextResponse.json({ error: 'Unsupported resource host' }, { status: 415 });
    } catch (error) {
        console.error('AI resource endpoint error:', error);
        return NextResponse.json({ error: 'Unable to retrieve resource' }, { status: 500 });
    }
}
