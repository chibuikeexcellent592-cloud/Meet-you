import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  appName?: string;
  logoUrl?: string;
  accentColor?: string;
  className?: string;
  downloadable?: boolean;
  onDownloaded?: () => void;
}

function triggerFileDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadLogoToDevice(appName = 'MEET YOU', logoUrl?: string): Promise<void> {
  const slug = (appName || 'meetyou')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'meetyou';
  const customLogo = (logoUrl || '').trim();

  if (customLogo) {
    try {
      const resp = await fetch(customLogo);
      if (resp.ok) {
        const blob = await resp.blob();
        const ext = blob.type.includes('png')
          ? 'png'
          : blob.type.includes('webp')
            ? 'webp'
            : blob.type.includes('svg')
              ? 'svg'
              : 'jpg';
        const url = URL.createObjectURL(blob);
        triggerFileDownload(url, `${slug}-logo.${ext}`);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        return;
      }
    } catch {
      // Fall back to canvas export or direct download
    }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = customLogo;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 512, 512);
        const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
        if (pngBlob) {
          const url = URL.createObjectURL(pngBlob);
          triggerFileDownload(url, `${slug}-logo.png`);
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          return;
        }
      }
    } catch {
      // Direct fallback below
    }
    triggerFileDownload(customLogo, `${slug}-logo.png`);
    return;
  }

  // Render default SVG emblem onto a crisp 512x512 PNG canvas
  const svgMarkup = `
    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 40 40" fill="none">
      <rect width="40" height="40" rx="11" fill="#EAF7FC" />
      <path d="M15.5 11.5C10.8056 11.5 7 15.1056 7 19.55C7 21.52 7.75 23.32 9 24.71L7.8 28.5L11.9 27.15C13.02 27.6 14.23 27.85 15.5 27.85C16.82 27.85 18.08 27.58 19.22 27.09" stroke="#87CEEB" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M24.5 12.15C29.1944 12.15 33 15.7556 33 20.2C33 22.17 32.25 23.97 31 25.36L32.2 29.15L28.1 27.8C26.98 28.25 25.77 28.5 24.5 28.5C20.25 28.5 16.75 25.55 16.12 21.7" stroke="#102A43" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `.trim();
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG rasterize failed'));
      img.src = svgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, 512, 512);
      const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (pngBlob) {
        const pngUrl = URL.createObjectURL(pngBlob);
        triggerFileDownload(pngUrl, `${slug}-logo.png`);
        setTimeout(() => URL.revokeObjectURL(pngUrl), 1500);
        return;
      }
    }
    triggerFileDownload(svgUrl, `${slug}-logo.svg`);
  } finally {
    setTimeout(() => URL.revokeObjectURL(svgUrl), 1500);
  }
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  appName = 'MEET YOU',
  logoUrl,
  accentColor,
  className = '',
  downloadable = false,
  onDownloaded,
}) => {
  const iconDim = size === 'sm' ? 28 : size === 'lg' ? 42 : 34;
  const words = appName.trim().split(/\s+/);
  const firstPart = words.length > 1 ? words.slice(0, -1).join(' ') + ' ' : '';
  const lastPart = words.length > 1 ? words[words.length - 1] : appName;
  const customLogo = (logoUrl || '').trim();
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [customLogo]);

  const content = (
    <>
      {customLogo && !imgError ? (
        <img
          src={customLogo}
          alt={`${appName} logo`}
          onError={() => setImgError(true)}
          style={{ width: iconDim, height: iconDim }}
          className="rounded-xl object-cover shrink-0 border border-slate-200/70 dark:border-white/10"
        />
      ) : (
        <svg
          width={iconDim}
          height={iconDim}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label={`${appName} emblem`}
          className="shrink-0"
        >
          <rect width="40" height="40" rx="11" className="fill-[#EAF7FC] dark:fill-[#16324F]" />
          <path
            d="M15.5 11.5C10.8056 11.5 7 15.1056 7 19.55C7 21.52 7.75 23.32 9 24.71L7.8 28.5L11.9 27.15C13.02 27.6 14.23 27.85 15.5 27.85C16.82 27.85 18.08 27.58 19.22 27.09"
            stroke="#87CEEB"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M24.5 12.15C29.1944 12.15 33 15.7556 33 20.2C33 22.17 32.25 23.97 31 25.36L32.2 29.15L28.1 27.8C26.98 28.25 25.77 28.5 24.5 28.5C20.25 28.5 16.75 25.55 16.12 21.7"
            className="stroke-[#102A43] dark:stroke-[#87CEEB]"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight whitespace-nowrap text-[#102A43] dark:text-white ${
            size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg'
          }`}
        >
          {firstPart}
          <span
            style={accentColor ? { color: accentColor } : undefined}
            className={accentColor ? '' : 'text-[#0284C7] dark:text-[#87CEEB]'}
          >
            {lastPart}
          </span>
        </span>
      )}
    </>
  );

  if (downloadable) {
    return (
      <button
        type="button"
        onClick={() => {
          void downloadLogoToDevice(appName, logoUrl).then(() => onDownloaded?.());
        }}
        title="Tap to save logo to your device"
        className={`inline-flex items-center gap-2.5 select-none cursor-pointer transition-opacity hover:opacity-85 active:scale-95 ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {content}
    </div>
  );
};
