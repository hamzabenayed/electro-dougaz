import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// Render once at build time; tab requests never fetch the original large logo.
export const dynamic = 'force-static';
export const size = { width: 64, height: 64 };
export const contentType = 'image/png';

export default async function Icon() {
  const logo = await readFile(join(process.cwd(), '../../public/logo/logo-enhanced.png'), 'base64');

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#ffffff',
        borderRadius: 12
      }}
    >
      {/* ImageResponse renders native image elements, not next/image. */}
      <img
        src={`data:image/png;base64,${logo}`}
        alt=""
        width={64}
        height={32}
        style={{ objectFit: 'contain' }}
      />
    </div>,
    size
  );
}
