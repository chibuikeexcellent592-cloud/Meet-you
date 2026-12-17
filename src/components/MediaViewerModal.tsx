import React, { useEffect, useState } from 'react';
import { X, Download, FileText, ShieldAlert } from 'lucide-react';
import { formatFileSize } from '../lib/media';

interface MediaViewerModalProps {
  media: {
    url: string;
    type: 'image' | 'video' | 'document';
    name?: string;
    size?: number;
    viewOnce?: boolean;
  } | null;
  viewerLabel?: string;
  onClose: () => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({ media, viewerLabel, onClose }) => {
  const [privacyShielded, setPrivacyShielded] = useState(false);

  useEffect(() => {
    if (!media?.viewOnce) {
      setPrivacyShielded(false);
      return;
    }

    const triggerShield = () => setPrivacyShielded(true);
    const clearShield = () => {
      if (!document.hidden && document.hasFocus()) {
        setPrivacyShielded(false);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) triggerShield();
      else clearShield();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'PrintScreen' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && ['3', '4', '5', 's', 'S'].includes(e.key))
      ) {
        e.preventDefault();
        triggerShield();
      }
    };

    window.addEventListener('blur', triggerShield);
    window.addEventListener('focus', clearShield);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('blur', triggerShield);
      window.removeEventListener('focus', clearShield);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [media]);

  if (!media) return null;
  const isViewOnce = Boolean(media.viewOnce);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex flex-col justify-between p-4 sm:p-6 select-none"
      onContextMenu={isViewOnce ? (e) => e.preventDefault() : undefined}
      onDragStart={isViewOnce ? (e) => e.preventDefault() : undefined}
      onClick={onClose}
    >
      <div className="flex items-center justify-between text-white gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate flex items-center gap-2">
            <span>{isViewOnce ? 'View-once media' : media.name || 'Media Preview'}</span>
            {isViewOnce && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10.5px] font-semibold">
                <ShieldAlert className="w-3 h-3" />
                Protected
              </span>
            )}
          </div>
          {media.size ? <div className="text-xs text-slate-300 font-mono-tabular">{formatFileSize(media.size)}</div> : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!isViewOnce && (
            <a
              href={`${media.url}?download=1`}
              download={media.name || 'download'}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 flex items-center justify-center my-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {media.type === 'image' && (
          <img
            src={media.url}
            alt={media.name || 'Image attachment'}
            draggable={!isViewOnce}
            onContextMenu={isViewOnce ? (e) => e.preventDefault() : undefined}
            className={`max-w-full max-h-[80vh] rounded-xl object-contain transition-all duration-150 ${
              isViewOnce && privacyShielded ? 'blur-2xl opacity-10 scale-95' : ''
            }`}
          />
        )}
        {media.type === 'video' && (
          <video
            src={media.url}
            controls
            autoPlay
            playsInline
            preload="metadata"
            controlsList={isViewOnce ? 'nodownload noremoteplayback' : undefined}
            disablePictureInPicture={isViewOnce}
            onContextMenu={isViewOnce ? (e) => e.preventDefault() : undefined}
            className={`max-w-full max-h-[80vh] rounded-xl bg-black transition-all duration-150 ${
              isViewOnce && privacyShielded ? 'blur-2xl opacity-10 scale-95' : ''
            }`}
          />
        )}
        {media.type === 'document' && (
          <div className="bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white rounded-2xl p-8 max-w-md w-full text-center space-y-4">
            <FileText className="w-12 h-12 mx-auto text-[#0284C7] dark:text-[#87CEEB]" />
            <div className="font-display font-bold text-lg break-words">{media.name}</div>
            {media.size && <div className="text-xs text-slate-500 font-mono-tabular">{formatFileSize(media.size)}</div>}
            {!isViewOnce && (
              <a
                href={`${media.url}?download=1`}
                download={media.name || 'document'}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-sm font-semibold"
              >
                <Download className="w-4 h-4" />
                Download File
              </a>
            )}
          </div>
        )}

        {/* Diagonal watermark overlay for View-Once */}
        {isViewOnce && viewerLabel && !privacyShielded && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around opacity-15 -rotate-12 overflow-hidden">
            <div className="text-sm font-mono font-bold tracking-widest text-white whitespace-nowrap">
              {viewerLabel} · VIEW ONCE · DO NOT SHARE
            </div>
            <div className="text-sm font-mono font-bold tracking-widest text-white whitespace-nowrap">
              {viewerLabel} · VIEW ONCE · DO NOT SHARE
            </div>
          </div>
        )}

        {/* Instant privacy shield when window loses focus or screenshot key detected */}
        {isViewOnce && privacyShielded && (
          <div
            onClick={() => setPrivacyShielded(false)}
            className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center text-center p-6 gap-3 cursor-pointer"
          >
            <ShieldAlert className="w-12 h-12 text-emerald-400" />
            <div className="text-base font-bold text-white">View-once privacy shield active</div>
            <p className="text-xs text-slate-300 max-w-xs">
              Screen capture, downloads, and background previewing are disabled for this message. Tap to resume viewing.
            </p>
          </div>
        )}
      </div>

      {isViewOnce && (
        <div className="text-center text-[11px] text-slate-400">
          This media will disappear as soon as you close this viewer.
        </div>
      )}
    </div>
  );
};
