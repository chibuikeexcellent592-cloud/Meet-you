import React from 'react';
import { Download, X } from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';
import { formatPrivateNumber } from '../types/meetyou';

export interface ProfilePhotoTarget {
  src?: string;
  name: string;
  subtitle?: string;
  privateNumber?: string;
  verified?: boolean;
}

interface ProfilePhotoModalProps {
  target: ProfilePhotoTarget | null;
  onClose: () => void;
}

export const ProfilePhotoModal: React.FC<ProfilePhotoModalProps> = ({ target, onClose }) => {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [target?.src]);

  React.useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const initials =
    target.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'U';

  const hasPhoto = Boolean(target.src && !imgFailed);

  const handleDownload = async () => {
    if (!target.src) return;
    try {
      const res = await fetch(target.src);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = target.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'profile-photo';
      a.download = `${safeName}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      const a = document.createElement('a');
      a.href = target.src;
      a.download = 'profile-photo.jpg';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/95 backdrop-blur-md flex flex-col text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`${target.name} profile photo`}
      onClick={onClose}
    >
      <header
        className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-black/40 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display font-bold text-base truncate">{target.name}</span>
              <VerifiedBadge verified={target.verified} size="sm" />
            </div>
            {(target.subtitle || target.privateNumber) && (
              <div className="text-xs text-slate-300 font-mono-tabular truncate">
                {target.subtitle || (target.privateNumber ? formatPrivateNumber(target.privateNumber) : '')}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasPhoto && (
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="min-h-[44px] min-w-[44px] px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
              aria-label="Save photo"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            aria-label="Close full-screen photo"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
        {hasPhoto ? (
          <img
            src={target.src}
            alt={target.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[84dvh] w-auto h-auto rounded-2xl object-contain shadow-2xl select-none"
          />
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-64 h-64 sm:w-80 sm:h-80 rounded-full bg-[#16324F] border-2 border-[#87CEEB]/40 flex flex-col items-center justify-center shadow-2xl select-none"
          >
            <span className="font-display text-6xl sm:text-7xl font-bold text-[#87CEEB] tracking-tight">
              {initials}
            </span>
            <span className="text-xs text-slate-300 mt-3">No profile photo uploaded</span>
          </div>
        )}
      </div>
    </div>
  );
};
