import React, { useEffect, useRef, useState } from 'react';
import { Check, Film, ImagePlus, Loader2, Palette, Sparkles, Sticker as StickerIcon, Video, X } from 'lucide-react';
import { createStickerApi } from '../lib/apiClient';
import { trimVideoStickerTo15Seconds, uploadMediaFile } from '../lib/media';
import type { StickerItem } from '../types/meetyou';

interface StickerCreatorModalProps {
  initialSticker?: { name?: string; packName?: string; imageUrl?: string } | null;
  onClose: () => void;
  onCreated: (sticker: StickerItem) => void;
}

type StickerShape = 'circle' | 'rounded' | 'starburst' | 'pill';

const STICKER_EMOJIS = [
  '😎', '🔥', '💙', '😂', '🥳', '✨', '💯', '👑',
  '🫡', '🤝', '🎉', '🫶', '🚀', '⚡', '🌈', '💎',
  '🥹', '😇', '🤩', '🙌', '💥', '🌟', '🎵', '💫',
];

const BG_SWATCHES = [
  '#0284C7',
  '#87CEEB',
  '#102A43',
  '#059669',
  '#E11D48',
  '#7C3AED',
  '#D97706',
  '#0F172A',
  'transparent',
];

export const StickerCreatorModal: React.FC<StickerCreatorModalProps> = ({
  initialSticker = null,
  onClose,
  onCreated,
}) => {
  const [mode, setMode] = useState<'studio' | 'photo' | 'video'>(
    initialSticker?.imageUrl ? 'photo' : 'studio',
  );
  const [name, setName] = useState(initialSticker?.name || '');
  const [packName, setPackName] = useState(initialSticker?.packName || 'My Stickers');

  // Studio design controls
  const [shape, setShape] = useState<StickerShape>('circle');
  const [bgColor, setBgColor] = useState('#0284C7');
  const [emoji, setEmoji] = useState('🔥');
  const [caption, setCaption] = useState(initialSticker?.imageUrl ? '' : 'LET’S GO!');
  const [whiteBorder, setWhiteBorder] = useState(true);

  // Photo sticker controls
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [photoFileName, setPhotoFileName] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Video sticker controls
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [preparingVideo, setPreparingVideo] = useState(false);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialSticker?.imageUrl) return;
    const url = initialSticker.imageUrl;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)) {
      setMode('video');
      setVideoPreviewUrl(url);
      return;
    }
    setMode('photo');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setPhotoImg(img);
    img.src = url;
  }, [initialSticker?.imageUrl]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl && videoPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const drawStickerCanvas = () => {
    if (mode === 'video') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 512;
    ctx.clearRect(0, 0, size, size);

    const drawShapePath = (inset: number) => {
      const cx = size / 2;
      const cy = size / 2;
      const r = size / 2 - inset;
      ctx.beginPath();

      if (shape === 'circle') {
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (shape === 'rounded') {
        const w = size - inset * 2;
        ctx.roundRect(inset, inset, w, w, 92);
      } else if (shape === 'pill') {
        const w = size - inset * 2;
        const h = w * 0.68;
        ctx.roundRect(inset, (size - h) / 2, w, h, h / 2);
      } else {
        const spikes = 16;
        const outerR = r;
        const innerR = r * 0.86;
        for (let i = 0; i < spikes * 2; i++) {
          const rad = i % 2 === 0 ? outerR : innerR;
          const angle = (Math.PI / spikes) * i - Math.PI / 2;
          const x = cx + Math.cos(angle) * rad;
          const y = cy + Math.sin(angle) * rad;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
    };

    if (mode === 'photo' && photoImg) {
      if (whiteBorder) {
        drawShapePath(20);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
      ctx.save();
      drawShapePath(whiteBorder ? 38 : 20);
      ctx.clip();

      const scale = Math.max(size / photoImg.width, size / photoImg.height);
      const dw = photoImg.width * scale;
      const dh = photoImg.height * scale;
      ctx.drawImage(photoImg, (size - dw) / 2, (size - dh) / 2, dw, dh);
      ctx.restore();

      if (caption.trim()) {
        ctx.save();
        ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#102A43';
        ctx.strokeText(caption.trim().slice(0, 18), size / 2, size - 54);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(caption.trim().slice(0, 18), size / 2, size - 54);
        ctx.restore();
      }
      return;
    }

    if (bgColor !== 'transparent') {
      if (whiteBorder) {
        drawShapePath(20);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
      drawShapePath(whiteBorder ? 38 : 24);
      ctx.fillStyle = bgColor;
      ctx.fill();

      ctx.save();
      drawShapePath(whiteBorder ? 38 : 24);
      ctx.clip();
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)');
      grad.addColorStop(0.45, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
    }

    const hasCaption = Boolean(caption.trim());
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${hasCaption ? '195px' : '250px'} "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.fillText(emoji || '😎', size / 2, hasCaption ? size * 0.43 : size * 0.52);
    ctx.restore();

    if (hasCaption) {
      ctx.save();
      const text = caption.trim().slice(0, 18).toUpperCase();
      ctx.font = '800 52px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#102A43';
      ctx.strokeText(text, size / 2, size * 0.77);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, size / 2, size * 0.77);
      ctx.restore();
    }
  };

  useEffect(() => {
    drawStickerCanvas();
  }, [mode, shape, bgColor, emoji, caption, whiteBorder, photoImg]);

  const handleSelectPhoto = (file: File) => {
    setError(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setPhotoImg(img);
      setPhotoFileName(file.name.replace(/\.[^.]+$/, ''));
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, '').slice(0, 24));
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      setError('Could not load that image file. Please select a PNG, JPG, or WebP.');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleSelectVideo = async (file: File) => {
    setError(null);
    const baseName = file.name.replace(/\.[^.]+$/, '');
    if (!name.trim()) setName(baseName.slice(0, 24));
    setPackName('Video Stickers');
    setPreparingVideo(true);
    try {
      const processed = await trimVideoStickerTo15Seconds(file);
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      const url = URL.createObjectURL(processed);
      setVideoFile(processed);
      setVideoPreviewUrl(url);
    } finally {
      setPreparingVideo(false);
    }
  };

  const handleSaveSticker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'video') {
      if (!videoFile) {
        setError('Please choose a video clip to turn into a video sticker.');
        return;
      }
      setSaving(true);
      setError(null);
      try {
        const readyClip = await trimVideoStickerTo15Seconds(videoFile);
        const cleanTitle = (name.trim() || readyClip.name.replace(/\.[^.]+$/, '') || 'Video Sticker').slice(0, 32);
        const uploadName = readyClip.name.includes('.') ? readyClip.name : `sticker-${Date.now()}.mp4`;
        const uploaded = await uploadMediaFile(readyClip, uploadName);
        const created = await createStickerApi({
          name: cleanTitle,
          packName: packName.trim() || 'Video Stickers',
          imageUrl: uploaded.mediaUrl,
          isPublic: false,
        });
        onCreated(created);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save video sticker.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (mode === 'photo' && !photoImg) {
      setError('Please select a photo first, or switch to Design Studio.');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    setError(null);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not export sticker PNG'))), 'image/png');
      });
      const cleanTitle = (name.trim() || caption.trim() || photoFileName || 'My Sticker').slice(0, 32);
      const file = new File([blob], `${cleanTitle.replace(/\s+/g, '_')}.png`, { type: 'image/png' });
      const uploaded = await uploadMediaFile(file, file.name);
      const created = await createStickerApi({
        name: cleanTitle,
        packName: packName.trim() || 'My Stickers',
        imageUrl: uploaded.mediaUrl,
        isPublic: false,
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save custom sticker.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB]">
              <StickerIcon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-[#102A43] dark:text-white">
                Sticker Creator Studio
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Design a sticker or turn any photo or video clip into a looping chat sticker.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A]">
          <button
            type="button"
            onClick={() => setMode('studio')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'studio'
                ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('photo')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'photo'
                ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('video');
              setPackName('Video Stickers');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'video'
                ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Video</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSaveSticker} className="grid md:grid-cols-[220px_1fr] gap-6 items-start">
          <div className="flex flex-col items-center gap-3">
            <div
              className="w-48 h-48 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center p-2 overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, rgba(148,163,184,0.14) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.14) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.14) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.14) 75%)',
                backgroundSize: '18px 18px',
                backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
              }}
            >
              {mode === 'video' ? (
                preparingVideo ? (
                  <div className="flex flex-col items-center gap-2 text-[#0284C7] dark:text-[#87CEEB] text-xs text-center px-3">
                    <Loader2 className="w-7 h-7 animate-spin" />
                    <span>Preparing 15s sticker clip...</span>
                  </div>
                ) : videoPreviewUrl ? (
                  <video
                    src={videoPreviewUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    onTimeUpdate={(e) => {
                      if (e.currentTarget.currentTime >= 15) {
                        e.currentTarget.currentTime = 0;
                      }
                    }}
                    className="w-44 h-44 object-cover rounded-2xl"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-400 text-xs text-center px-3">
                    <Video className="w-8 h-8" />
                    <span>Pick any video clip (auto-cut to 15s)</span>
                  </div>
                )
              ) : (
                <canvas ref={canvasRef} width={512} height={512} className="w-44 h-44 object-contain" />
              )}
            </div>

            {mode === 'photo' && (
              <>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSelectPhoto(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{photoImg ? 'Change Photo' : 'Choose Photo'}</span>
                </button>
              </>
            )}

            {mode === 'video' && (
              <>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleSelectVideo(f);
                  }}
                />
                <button
                  type="button"
                  disabled={preparingVideo}
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Film className="w-4 h-4" />
                  <span>{preparingVideo ? 'Clipping to 15s...' : videoFile ? 'Change Video Clip' : 'Choose Video Clip'}</span>
                </button>
              </>
            )}

            {mode !== 'video' && (
              <label className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] text-xs font-medium cursor-pointer text-[#102A43] dark:text-slate-200">
                <span>White Sticker Border</span>
                <input
                  type="checkbox"
                  checked={whiteBorder}
                  onChange={(e) => setWhiteBorder(e.target.checked)}
                  className="w-4 h-4 accent-[#0284C7]"
                />
              </label>
            )}
          </div>

          <div className="space-y-4">
            {mode !== 'video' && (
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Cutout Shape
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'circle', label: 'Circle' },
                      { id: 'rounded', label: 'Square' },
                      { id: 'starburst', label: 'Burst' },
                      { id: 'pill', label: 'Badge' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setShape(item.id)}
                      className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                        shape === item.id
                          ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] border-transparent'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'studio' && (
              <>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Background Color</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {BG_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setBgColor(swatch)}
                        title={swatch === 'transparent' ? 'Transparent' : swatch}
                        className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-transform ${
                          bgColor === swatch ? 'scale-110 border-[#102A43] dark:border-white' : 'border-slate-200 dark:border-slate-700'
                        }`}
                        style={
                          swatch === 'transparent'
                            ? {
                                backgroundImage:
                                  'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%)',
                                backgroundSize: '8px 8px',
                              }
                            : { backgroundColor: swatch }
                        }
                      >
                        {bgColor === swatch && (
                          <Check className={`w-3.5 h-3.5 ${swatch === '#87CEEB' || swatch === 'transparent' ? 'text-[#102A43]' : 'text-white'}`} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    Center Icon / Emoji
                  </label>
                  <div className="grid grid-cols-8 gap-1.5">
                    {STICKER_EMOJIS.map((em, i) => (
                      <button
                        key={`${em}-${i}`}
                        type="button"
                        onClick={() => setEmoji(em)}
                        className={`h-9 rounded-lg text-lg flex items-center justify-center transition-colors ${
                          emoji === em
                            ? 'bg-[#EAF7FC] dark:bg-[#16324F] ring-2 ring-[#0284C7]'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {mode !== 'video' && (
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Sticker Caption Text (optional)
                </label>
                <input
                  type="text"
                  maxLength={18}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="e.g. GOOD VIBES"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white"
                />
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Sticker Name
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={mode === 'video' ? 'Funny Video Sticker' : 'My Sticker'}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                  Pack Name
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={packName}
                  onChange={(e) => setPackName(e.target.value)}
                  placeholder="My Stickers"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white"
                />
              </div>
            </div>

            <div className="px-3.5 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#0D1B2A] text-[11.5px] font-medium text-[#0284C7] dark:text-[#87CEEB]">
              Saved privately to your personal sticker collection. Only you can see stickers you create.
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || preparingVideo}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
              >
                {saving || preparingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <StickerIcon className="w-4 h-4" />}
                <span>{preparingVideo ? 'Clipping video...' : saving ? 'Saving Sticker...' : 'Save & Use Sticker'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
