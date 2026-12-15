import React from 'react';
import { X, Download, FileText } from 'lucide-react';
import { formatFileSize } from '../lib/media';

interface MediaViewerModalProps {
  media: {
    url: string;
    type: 'image' | 'video' | 'document';
    name?: string;
    size?: number;
  } | null;
  onClose: () => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({ media, onClose }) => {
  if (!media) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col justify-between p-4 sm:p-6"
      onClick={onClose}
    >
      <div className="flex items-center justify-between text-white" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{media.name || 'Media Preview'}</div>
          {media.size ? <div className="text-xs text-slate-300 font-mono-tabular">{formatFileSize(media.size)}</div> : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={`${media.url}?download=1`}
            download={media.name || 'download'}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-4 h-4" />
            Download
          </a>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center my-4 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {media.type === 'image' && (
          <img
            src={media.url}
            alt={media.name || 'Image attachment'}
            className="max-w-full max-h-[80vh] rounded-xl object-contain"
          />
        )}
        {media.type === 'video' && (
          <video
            src={media.url}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="max-w-full max-h-[80vh] rounded-xl bg-black"
          />
        )}
        {media.type === 'document' && (
          <div className="bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white rounded-2xl p-8 max-w-md w-full text-center space-y-4">
            <FileText className="w-12 h-12 mx-auto text-[#0284C7] dark:text-[#87CEEB]" />
            <div className="font-display font-bold text-lg break-words">{media.name}</div>
            {media.size && <div className="text-xs text-slate-500 font-mono-tabular">{formatFileSize(media.size)}</div>}
            <a
              href={`${media.url}?download=1`}
              download={media.name || 'document'}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-sm font-semibold"
            >
              <Download className="w-4 h-4" />
              Download File
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
