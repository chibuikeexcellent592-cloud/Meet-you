import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  appName?: string;
  logoUrl?: string;
  accentColor?: string;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  appName = 'MEET YOU',
  logoUrl,
  accentColor,
  className = '',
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

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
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
    </div>
  );
};
