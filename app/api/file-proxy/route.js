import { NextResponse } from 'next/server';
import { getGoogleDriveFile } from '@/lib/google-drive-file';

export const dynamic = 'force-dynamic';

export const maxDuration = 60;


export async function GET(req) {
    try {
        const { searchParams } = new URL(req.url);
        const fileUrl = searchParams.get('url');
        const isDownload = searchParams.get('download') === '1';
        if (!fileUrl) {
            return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
        }

        const file = await getGoogleDriveFile(fileUrl, isDownload);
        if (file.error) return NextResponse.json({ error: file.error }, { status: file.status });

        const encodedName = encodeURIComponent(file.fileName).replace(/'/g, '%27');
        return new NextResponse(file.buffer, {
            headers: {
                'Content-Type': file.contentType,
                'Content-Disposition': `attachment; filename*=UTF-8''${encodedName}`,
                'Cache-Control': 'public, max-age=3600',
            },
        });

    } catch (error) {
        console.error('File proxy error:', error);
        return NextResponse.json({ error: 'Proxy failed' }, { status: 500 });
    }
}
