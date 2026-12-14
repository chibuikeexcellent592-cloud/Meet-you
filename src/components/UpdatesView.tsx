import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Camera,
  Check,
  ChevronLeft,
  ChevronUp,
  Clock,
  Crop,
  Eraser,
  Eye,
  Flag,
  Globe,
  Heart,
  Link2,
  Loader2,
  Megaphone,
  MoreHorizontal,
  Music,
  Pause,
  PenLine,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat2,
  Search,
  Send,
  Sparkles,
  Sticker as StickerIcon,
  Trash2,
  Type,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  createOrOpenDirectChatApi,
  deleteStatusApi,
  fetchLiveMusicFeedApi,
  fetchStatusesApi,
  fetchStickersApi,
  postStatusApi,
  refreshLiveMusicFeedApi,
  resolveMusicLinkApi,
  searchWorldwideMusicApi,
  sendMessageApi,
  updateMyProfile,
  viewStatusApi,
} from '../lib/apiClient';
import { uploadMediaFile } from '../lib/media';
import { wsClient } from '../lib/wsClient';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { ReportModal } from './ReportModal';
import {
  formatTimestampTime,
  type Announcement,
  type ContactItem,
  type LiveMusicFeed,
  type StatusTextOverlay,
  type StatusUpdate,
  type StickerItem,
  type UserProfile,
  type WorldwideMusicTrack,
} from '../types/meetyou';

interface UpdatesViewProps {
  currentUser: UserProfile;
  contacts?: ContactItem[];
  announcements?: Announcement[];
  allowStatusPosting?: boolean;
  initialOpenComposer?: boolean;
  onConsumedInitialComposer?: () => void;
  onProfileUpdated?: (profile: UserProfile) => void;
  onOpenChat: (convId: string) => void;
}

const BG_PALETTE = ['#102A43', '#0284C7', '#0F766E', '#4338CA', '#7C2D12', '#1E293B'];

const STATUS_FILTERS: Array<{ id: string; label: string; css: string }> = [
  { id: 'Original', label: 'Original', css: 'none' },
  { id: 'Sky Crisp', label: 'Sky Crisp', css: 'contrast(1.08) saturate(1.22) brightness(1.04)' },
  { id: 'Warm Sunset', label: 'Warm Sunset', css: 'sepia(0.28) saturate(1.35) brightness(1.03)' },
  { id: 'Noir', label: 'Noir', css: 'grayscale(1) contrast(1.2)' },
  { id: 'Vivid', label: 'Vivid', css: 'saturate(1.55) contrast(1.1)' },
  { id: 'Retro', label: 'Retro', css: 'sepia(0.45) contrast(0.95) brightness(0.96)' },
];

const WORLDWIDE_COUNTRIES: Array<{ code: string; label: string }> = [
  { code: 'NG', label: 'Nigeria (NG)' },
  { code: 'US', label: 'United States (US)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'GH', label: 'Ghana (GH)' },
  { code: 'ZA', label: 'South Africa (ZA)' },
  { code: 'KE', label: 'Kenya (KE)' },
  { code: 'CA', label: 'Canada (CA)' },
  { code: 'IN', label: 'India (IN)' },
  { code: 'BR', label: 'Brazil (BR)' },
  { code: 'FR', label: 'France (FR)' },
  { code: 'DE', label: 'Germany (DE)' },
  { code: 'ES', label: 'Spain (ES)' },
  { code: 'JP', label: 'Japan (JP)' },
  { code: 'KR', label: 'South Korea (KR)' },
  { code: 'MX', label: 'Mexico (MX)' },
  { code: 'AU', label: 'Australia (AU)' },
];

const DRAW_COLORS = ['#FFFFFF', '#87CEEB', '#F43F5E', '#FBBF24', '#34D399', '#102A43'];

function detectBrowserCountry(saved?: string): string {
  if (saved && /^[A-Z]{2}$/.test(saved)) return saved;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Lagos')) return 'NG';
    if (tz.includes('Accra')) return 'GH';
    if (tz.includes('Johannesburg')) return 'ZA';
    if (tz.includes('Nairobi')) return 'KE';
    if (tz.includes('London')) return 'GB';
    if (tz.includes('Toronto') || tz.includes('Vancouver')) return 'CA';
    if (tz.includes('Kolkata') || tz.includes('Calcutta')) return 'IN';
    if (tz.includes('Sao_Paulo')) return 'BR';
    if (tz.includes('Paris')) return 'FR';
    if (tz.includes('Berlin')) return 'DE';
    if (tz.includes('Madrid')) return 'ES';
    if (tz.includes('Tokyo')) return 'JP';
    if (tz.includes('Seoul')) return 'KR';
    if (tz.includes('Mexico_City')) return 'MX';
    if (tz.includes('Sydney') || tz.includes('Melbourne')) return 'AU';
    const lang = navigator.language || '';
    const region = lang.split('-')[1]?.toUpperCase();
    if (region && /^[A-Z]{2}$/.test(region)) return region;
  } catch {
    // fallback
  }
  return 'US';
}

function getFilterCss(filterName?: string): string {
  return STATUS_FILTERS.find((f) => f.id === filterName)?.css || 'none';
}

function getFontClass(style?: StatusUpdate['textStyle']): string {
  if (style === 'serif') return 'font-serif';
  if (style === 'mono') return 'font-mono';
  return 'font-display';
}

function formatRelativeAge(ts?: number | null): string {
  if (!ts) return 'Just now';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function isVideoFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true;
  return /\.(mp4|mov|m4v|webm|3gp|3g2|mkv|ogv|mpeg|mpg|avi)$/i.test(file.name || '');
}

export const UpdatesView: React.FC<UpdatesViewProps> = ({
  currentUser,
  contacts = [],
  announcements = [],
  allowStatusPosting = true,
  initialOpenComposer = false,
  onConsumedInitialComposer,
  onProfileUpdated,
  onOpenChat,
}) => {
  const [statuses, setStatuses] = useState<StatusUpdate[]>([]);
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const [search, setSearch] = useState('');
  const [viewingStatus, setViewingStatus] = useState<StatusUpdate | null>(null);
  const [replyText, setReplyText] = useState('');
  const [heartedIds, setHeartedIds] = useState<Set<string>>(new Set());
  const [showViewerMenu, setShowViewerMenu] = useState(false);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [reportStatusTarget, setReportStatusTarget] = useState<StatusUpdate | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Full-screen Dark Status Editor state (IMG_7014)
  const [showComposer, setShowComposer] = useState(false);
  const [compType, setCompType] = useState<'text' | 'image' | 'video'>('text');
  const [textBody, setTextBody] = useState('');
  const [textStyle, setTextStyle] = useState<'sans' | 'serif' | 'mono'>('sans');
  const [bgColor, setBgColor] = useState(BG_PALETTE[0]);
  const [caption, setCaption] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [selectedFilter, setSelectedFilter] = useState('Original');
  const [showFilterTray, setShowFilterTray] = useState(false);

  // Worldwide Music & Live 10-Minute Auto-Updating Feed state
  const [selectedTrack, setSelectedTrack] = useState<WorldwideMusicTrack | null>(null);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [musicTab, setMusicTab] = useState<'live' | 'browse' | 'link' | 'upload'>('live');
  const [musicCountry, setMusicCountry] = useState<string>(() => detectBrowserCountry(currentUser.countryCode));
  const [musicEra, setMusicEra] = useState<'all' | 'latest' | 'classic'>('all');
  const [musicQuery, setMusicQuery] = useState('');
  const [musicResults, setMusicResults] = useState<WorldwideMusicTrack[]>([]);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicLinkInput, setMusicLinkInput] = useState('');
  const [musicLinkLoading, setMusicLinkLoading] = useState(false);
  const [musicPickerError, setMusicPickerError] = useState<string | null>(null);
  const [previewPlayingId, setPreviewPlayingId] = useState<string>('');
  const pickerAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  const [liveMusicFeed, setLiveMusicFeed] = useState<LiveMusicFeed | null>(null);
  const [liveFeedSyncing, setLiveFeedSyncing] = useState(false);
  const [liveFeedCountdown, setLiveFeedCountdown] = useState('10:00');
  const [feedPlayingId, setFeedPlayingId] = useState<string>('');
  const feedAudioRef = useRef<HTMLAudioElement | null>(null);
  const autoRefreshingFeedRef = useRef(false);

  // Image Text Overlay state
  const [textOverlay, setTextOverlay] = useState<StatusTextOverlay | null>(null);
  const [editingOverlayText, setEditingOverlayText] = useState(false);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const draggingOverlayRef = useRef(false);

  // Full-Screen Viewer progress & audio
  const [slideProgress, setSlideProgress] = useState(0);
  const [viewerPaused, setViewerPaused] = useState(false);
  const [viewerMuted, setViewerMuted] = useState(false);
  const viewerAudioRef = useRef<HTMLAudioElement | null>(null);
  const viewerSwipeStartY = useRef<number | null>(null);

  const [selectedSticker, setSelectedSticker] = useState<{ imageUrl: string; name: string } | null>(null);
  const [showStickerTray, setShowStickerTray] = useState(false);
  const [showMentions, setShowMentions] = useState(false);

  // Freehand draw canvas
  const [drawActive, setDrawActive] = useState(false);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [hasDrawStrokes, setHasDrawStrokes] = useState(false);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  // Privacy selectors matching IMG_7014 bottom pills
  const [excludedUids, setExcludedUids] = useState<string[]>([]);
  const [closeFriendsOnly, setCloseFriendsOnly] = useState(false);
  const [showExcludeModal, setShowExcludeModal] = useState(false);
  const [showCloseFriendsModal, setShowCloseFriendsModal] = useState(false);
  const [closeFriendsDraft, setCloseFriendsDraft] = useState<string[]>(currentUser.closeFriendUids || []);

  const [posting, setPosting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const swipeFilterStartY = useRef<number | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const loadStatuses = async () => {
    try {
      const list = await fetchStatusesApi();
      setStatuses(list);
    } catch {
      // ignore
    }
  };

  const handleManualSyncLiveFeed = async () => {
    if (liveFeedSyncing) return;
    setLiveFeedSyncing(true);
    try {
      const feed = await refreshLiveMusicFeedApi();
      setLiveMusicFeed(feed);
      flash('Live global songs synced');
    } catch {
      // ignore transient errors
    } finally {
      setLiveFeedSyncing(false);
      autoRefreshingFeedRef.current = false;
    }
  };

  useEffect(() => {
    void loadStatuses();
    void fetchStickersApi().then(setStickers).catch(() => {});
    void fetchLiveMusicFeedApi().then(setLiveMusicFeed).catch(() => {});
    const unsubStatus = wsClient.on('status:new', () => {
      void loadStatuses();
    });
    const unsubLiveMusic = wsClient.on('music:live-update', (data) => {
      const feed = data.feed as LiveMusicFeed | undefined;
      if (feed && Array.isArray(feed.tracks)) {
        setLiveMusicFeed(feed);
        autoRefreshingFeedRef.current = false;
      }
    });
    return () => {
      unsubStatus();
      unsubLiveMusic();
    };
  }, [currentUser.uid]);

  useEffect(() => {
    if (!liveMusicFeed?.nextRefreshAt) return;
    const tick = () => {
      const remainingMs = Math.max(0, liveMusicFeed.nextRefreshAt - Date.now());
      const mins = Math.floor(remainingMs / 60_000);
      const secs = Math.floor((remainingMs % 60_000) / 1000);
      setLiveFeedCountdown(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
      if (remainingMs <= 0 && !autoRefreshingFeedRef.current) {
        autoRefreshingFeedRef.current = true;
        void refreshLiveMusicFeedApi()
          .then((feed) => setLiveMusicFeed(feed))
          .catch(() => {})
          .finally(() => {
            autoRefreshingFeedRef.current = false;
          });
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [liveMusicFeed?.nextRefreshAt]);

  useEffect(() => {
    setCloseFriendsDraft(currentUser.closeFriendUids || []);
  }, [currentUser.closeFriendUids]);

  useEffect(() => {
    if (initialOpenComposer) {
      openComposerMode('image');
      onConsumedInitialComposer?.();
    }
  }, [initialOpenComposer]);

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  // Fetch worldwide music whenever picker opens or country/era/query changes
  useEffect(() => {
    if (!showMusicPicker || musicTab !== 'browse') return;
    let active = true;
    const timer = window.setTimeout(() => {
      setMusicLoading(true);
      setMusicPickerError(null);
      void searchWorldwideMusicApi({ q: musicQuery, country: musicCountry, era: musicEra })
        .then((res) => {
          if (active) setMusicResults(res.tracks);
        })
        .catch((err) => {
          if (active) setMusicPickerError(err instanceof Error ? err.message : 'Unable to load songs.');
        })
        .finally(() => {
          if (active) setMusicLoading(false);
        });
    }, musicQuery ? 260 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showMusicPicker, musicTab, musicQuery, musicCountry, musicEra]);

  const stopPickerAudio = () => {
    if (pickerAudioRef.current) {
      pickerAudioRef.current.pause();
      pickerAudioRef.current.currentTime = 0;
    }
    setPreviewPlayingId('');
  };

  const resetComposer = () => {
    stopPickerAudio();
    setTextBody('');
    setCaption('');
    setMediaFile(null);
    setRotationDeg(0);
    setSelectedFilter('Original');
    setShowFilterTray(false);
    setSelectedTrack(null);
    setShowMusicPicker(false);
    setMusicQuery('');
    setMusicLinkInput('');
    setMusicPickerError(null);
    setTextOverlay(null);
    setEditingOverlayText(false);
    setSelectedSticker(null);
    setShowStickerTray(false);
    setShowMentions(false);
    setDrawActive(false);
    setHasDrawStrokes(false);
    setExcludedUids([]);
    setCloseFriendsOnly(false);
    setUploadProgress(null);
    setError(null);
    if (drawCanvasRef.current) {
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, drawCanvasRef.current.width, drawCanvasRef.current.height);
    }
  };

  const openComposerMode = (mode: 'text' | 'image') => {
    if (!allowStatusPosting && currentUser.role === 'user') {
      flash('Status updates are currently paused by the administrator.');
      return;
    }
    resetComposer();
    setCompType(mode);
    setShowComposer(true);
  };

  const filteredStatuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return statuses;
    return statuses.filter(
      (s) =>
        s.authorName.toLowerCase().includes(q) ||
        (s.text || '').toLowerCase().includes(q) ||
        (s.caption || '').toLowerCase().includes(q),
    );
  }, [statuses, search]);

  const authorStatuses = useMemo(() => {
    if (!viewingStatus) return [];
    const list = statuses.filter((s) => s.uid === viewingStatus.uid);
    return list.length > 0 ? list : [viewingStatus];
  }, [statuses, viewingStatus]);

  const activeSlideIdx = useMemo(() => {
    if (!viewingStatus) return 0;
    const idx = authorStatuses.findIndex((s) => s.id === viewingStatus.id);
    return idx >= 0 ? idx : 0;
  }, [authorStatuses, viewingStatus]);

  const openStatus = async (st: StatusUpdate) => {
    setViewingStatus(st);
    setSlideProgress(0);
    setViewerPaused(false);
    setShowViewerMenu(false);
    setShowViewersDrawer(false);
    setReplyText('');
    if (st.uid !== currentUser.uid) {
      try {
        const updated = await viewStatusApi(st.id);
        setViewingStatus(updated);
      } catch {
        // ignore
      }
    }
  };

  const stepSlide = (delta: number) => {
    if (authorStatuses.length <= 1) {
      if (delta > 0) setViewingStatus(null);
      return;
    }
    const nextIdx = activeSlideIdx + delta;
    if (nextIdx < 0 || nextIdx >= authorStatuses.length) {
      setViewingStatus(null);
      return;
    }
    void openStatus(authorStatuses[nextIdx]);
  };

  // Auto-advance segmented status progress bar when viewing status
  useEffect(() => {
    if (!viewingStatus) return;
    const paused =
      viewerPaused ||
      showViewerMenu ||
      showViewersDrawer ||
      Boolean(reportStatusTarget) ||
      Boolean(replyText.trim());
    if (paused) return;

    const durationMs = viewingStatus.type === 'video' ? 15000 : 6500;
    const stepMs = 50;
    const inc = (stepMs / durationMs) * 100;
    const timer = window.setInterval(() => {
      setSlideProgress((prev) => {
        if (prev + inc >= 100) {
          window.setTimeout(() => stepSlide(1), 0);
          return 100;
        }
        return prev + inc;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [
    viewingStatus?.id,
    viewingStatus?.type,
    viewerPaused,
    showViewerMenu,
    showViewersDrawer,
    reportStatusTarget,
    replyText,
    activeSlideIdx,
    authorStatuses.length,
  ]);

  // Play/pause status soundtrack inside viewer
  useEffect(() => {
    const audio = viewerAudioRef.current;
    if (!audio) return;
    if (!viewingStatus?.musicPreviewUrl) {
      audio.pause();
      return;
    }
    audio.muted = viewerMuted;
    void audio.play().catch(() => {
      // Browser autoplay policy may start muted or require user tap on mute button
    });
  }, [viewingStatus?.id, viewingStatus?.musicPreviewUrl, viewerMuted]);

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawActive || !drawCanvasRef.current) return;
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const scaleX = drawCanvasRef.current.width / rect.width;
    const scaleY = drawCanvasRef.current.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const ctx = drawCanvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    setHasDrawStrokes(true);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawActive || !isDrawingRef.current || !drawCanvasRef.current) return;
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const scaleX = drawCanvasRef.current.width / rect.width;
    const scaleY = drawCanvasRef.current.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const ctx = drawCanvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleDrawPointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearDrawing = () => {
    if (!drawCanvasRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx?.clearRect(0, 0, drawCanvasRef.current.width, drawCanvasRef.current.height);
    setHasDrawStrokes(false);
  };

  const compositeEditedImage = async (): Promise<File | null> => {
    const drawCanvas = drawCanvasRef.current;
    if (compType === 'image' && mediaFile && mediaPreviewUrl) {
      const needsCompression = mediaFile.size > 1.2 * 1024 * 1024 && !mediaFile.type.includes('gif');
      if (!hasDrawStrokes && rotationDeg === 0 && !needsCompression) return mediaFile;
      try {
        const img = new Image();
        img.src = mediaPreviewUrl;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image load failed'));
        });
        const naturalW = img.naturalWidth || 720;
        const naturalH = img.naturalHeight || 1280;
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
        const targetW = Math.max(1, Math.round(naturalW * scale));
        const targetH = Math.max(1, Math.round(naturalH * scale));
        const swapped = rotationDeg % 180 !== 0;

        const out = document.createElement('canvas');
        out.width = swapped ? targetH : targetW;
        out.height = swapped ? targetW : targetH;
        const ctx = out.getContext('2d');
        if (!ctx) return mediaFile;
        ctx.save();
        ctx.translate(out.width / 2, out.height / 2);
        ctx.rotate((rotationDeg * Math.PI) / 180);
        ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
        ctx.restore();
        if (drawCanvas && hasDrawStrokes) {
          ctx.drawImage(drawCanvas, 0, 0, out.width, out.height);
        }
        const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/jpeg', 0.88));
        return blob ? new File([blob], 'status-image.jpg', { type: 'image/jpeg' }) : mediaFile;
      } catch {
        return mediaFile;
      }
    }

    if (compType === 'text' && hasDrawStrokes && drawCanvas) {
      const out = document.createElement('canvas');
      out.width = 720;
      out.height = 1280;
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, out.width, out.height);
      if (textBody.trim()) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        const lines = textBody.trim().split('\n').slice(0, 10);
        lines.forEach((line, idx) => {
          ctx.fillText(line.slice(0, 36), out.width / 2, 520 + idx * 58);
        });
      }
      ctx.drawImage(drawCanvas, 0, 0, out.width, out.height);
      const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/jpeg', 0.88));
      return blob ? new File([blob], 'status-draw.jpg', { type: 'image/jpeg' }) : null;
    }
    return null;
  };

  const handlePost = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setPosting(true);
    setUploadProgress(null);
    try {
      let mediaUrl = '';
      let finalType: 'text' | 'image' | 'video' = compType;

      if (compType !== 'text') {
        if (!mediaFile) throw new Error('Select a photo or video, or switch to Text mode.');
        const videoSelected = isVideoFile(mediaFile);
        const fileToUpload = videoSelected ? mediaFile : (await compositeEditedImage()) || mediaFile;
        setUploadProgress(0);
        const uploaded = await uploadMediaFile(fileToUpload, fileToUpload.name, (pct) => setUploadProgress(pct));
        mediaUrl = uploaded.mediaUrl;
        finalType =
          videoSelected || uploaded.mimeType.startsWith('video/') || /\.(mp4|mov|m4v|webm|3gp|3g2|mkv|ogv)$/i.test(uploaded.fileName)
            ? 'video'
            : 'image';
      } else if (hasDrawStrokes) {
        const composited = await compositeEditedImage();
        if (composited) {
          setUploadProgress(0);
          const uploaded = await uploadMediaFile(composited, composited.name, (pct) => setUploadProgress(pct));
          mediaUrl = uploaded.mediaUrl;
          finalType = 'image';
        }
      } else if (!textBody.trim()) {
        throw new Error('Write something or attach a photo/video.');
      }

      const visibility: StatusUpdate['visibility'] = closeFriendsOnly
        ? 'close_friends'
        : excludedUids.length > 0
          ? 'excluded'
          : 'everyone';

      await postStatusApi({
        type: finalType,
        text: finalType === 'text' ? textBody.trim() : undefined,
        bgColor: finalType === 'text' ? bgColor : undefined,
        mediaUrl: mediaUrl || undefined,
        caption: caption.trim() || undefined,
        filter: selectedFilter !== 'Original' ? selectedFilter : undefined,
        musicTrack: selectedTrack ? `${selectedTrack.title} — ${selectedTrack.artist}` : undefined,
        musicArtist: selectedTrack?.artist || undefined,
        musicArtwork: selectedTrack?.artworkUrl || undefined,
        musicPreviewUrl: selectedTrack?.previewUrl || undefined,
        musicSourceUrl: selectedTrack?.sourceUrl || undefined,
        textOverlay: textOverlay && textOverlay.text.trim() ? { ...textOverlay, text: textOverlay.text.trim() } : undefined,
        stickerOverlay: selectedSticker || undefined,
        textStyle,
        excludedUids: excludedUids.length > 0 ? excludedUids : undefined,
        closeFriendsOnly,
        visibility,
      });

      setShowComposer(false);
      resetComposer();
      await loadStatuses();
      flash('Status posted for 24h');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post status.');
    } finally {
      setPosting(false);
      setUploadProgress(null);
    }
  };

  const handleReshareStatus = async (st: StatusUpdate) => {
    setShowViewerMenu(false);
    try {
      await postStatusApi({
        type: st.type,
        text: st.text,
        bgColor: st.bgColor,
        mediaUrl: st.mediaUrl,
        caption: st.caption,
        filter: st.filter,
        musicTrack: st.musicTrack,
        musicArtist: st.musicArtist,
        musicArtwork: st.musicArtwork,
        musicPreviewUrl: st.musicPreviewUrl,
        musicSourceUrl: st.musicSourceUrl,
        textOverlay: st.textOverlay,
        stickerOverlay: st.stickerOverlay,
        textStyle: st.textStyle,
        resharedFrom: {
          uid: st.resharedFrom?.uid || st.uid,
          authorName: st.resharedFrom?.authorName || st.authorName,
        },
        visibility: 'everyone',
      });
      await loadStatuses();
      flash('Reshared to your status');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Unable to reshare status');
    }
  };

  const handleSaveCloseFriends = async () => {
    try {
      const updated = await updateMyProfile({ closeFriendUids: closeFriendsDraft });
      onProfileUpdated?.(updated);
      setShowCloseFriendsModal(false);
      flash(`Saved ${closeFriendsDraft.length} close friend(s)`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Unable to update close friends');
    }
  };

  const handleDeleteStatus = async (id: string) => {
    try {
      await deleteStatusApi(id);
      if (viewingStatus?.id === id) setViewingStatus(null);
      await loadStatuses();
      flash('Status deleted');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Unable to delete status');
    }
  };

  const handleReactOrReply = async (emoji?: string, stayInViewer = false) => {
    if (!viewingStatus) return;
    if (emoji) {
      try {
        await viewStatusApi(viewingStatus.id, emoji);
      } catch {
        // ignore
      }
      if (emoji === '❤️') {
        setHeartedIds((prev) => new Set(prev).add(viewingStatus.id));
      }
      if (stayInViewer) {
        flash(`Reacted ${emoji}`);
        return;
      }
    }
    const text = emoji ? `Reacted ${emoji} to your status` : replyText.trim();
    if (!text) return;
    try {
      const convId = await createOrOpenDirectChatApi(viewingStatus.uid);
      await sendMessageApi(convId, {
        type: 'text',
        text: `[Status Reply] ${text}`,
      });
      setReplyText('');
      setViewingStatus(null);
      onOpenChat(convId);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Unable to send status reply');
    }
  };

  const handleMediaPicked = (file?: File | null) => {
    if (!file) return;
    setMediaFile(file);
    setCompType(isVideoFile(file) ? 'video' : 'image');
    setError(null);
  };

  const insertMention = (name: string) => {
    const tag = `@${name} `;
    if (compType === 'text' && !caption) {
      setTextBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tag}`);
    } else {
      setCaption((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tag}`);
    }
    setShowMentions(false);
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F4F6F8] dark:bg-[#0B141A] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-6 pb-24 md:pb-8">
        {/* Top utility row */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#102A43] dark:text-white">
              Updates
            </h1>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openComposerMode('image')}
                title="Camera & Media Status"
                className="w-9 h-9 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white hover:border-[#87CEEB]"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openComposerMode('text')}
                title="Write status"
                className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center hover:opacity-95"
              >
                <PenLine className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search status updates"
              className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
            />
          </div>
        </div>

        {/* Status Section (9:16 Vertical Cards) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">Status</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Disappears after 24h</span>
          </div>

          <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
            <button
              type="button"
              onClick={() => openComposerMode('text')}
              className="w-[116px] sm:w-[128px] h-[196px] rounded-2xl bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 shrink-0 p-3 flex flex-col justify-between items-center hover:border-[#87CEEB] transition-colors"
            >
              <div />
              <div className="relative">
                <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="lg" />
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0284C7] text-white border-2 border-white dark:border-[#1C2A33] flex items-center justify-center">
                  <Plus className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="text-xs font-semibold text-[#102A43] dark:text-white">Add status</span>
            </button>

            {filteredStatuses.map((st) => (
              <div
                key={st.id}
                className="relative w-[116px] sm:w-[128px] h-[196px] rounded-2xl overflow-hidden shrink-0 group border border-slate-200 dark:border-slate-800"
              >
                <button
                  type="button"
                  onClick={() => void openStatus(st)}
                  className="w-full h-full relative flex flex-col justify-between p-2.5 text-left"
                  style={st.type === 'text' ? { backgroundColor: st.bgColor || '#102A43' } : undefined}
                >
                  {st.type === 'image' && st.mediaUrl && (
                    <img
                      src={st.mediaUrl}
                      alt={st.authorName}
                      style={{ filter: getFilterCss(st.filter) }}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                  {st.type === 'video' && st.mediaUrl && (
                    <video
                      src={st.mediaUrl}
                      preload="metadata"
                      muted
                      playsInline
                      style={{ filter: getFilterCss(st.filter) }}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />

                  <div className="relative z-10 flex items-center justify-between w-full">
                    <div
                      className={`p-0.5 rounded-full border-2 bg-black/20 ${
                        st.closeFriendsOnly ? 'border-purple-400' : 'border-[#0284C7] dark:border-[#87CEEB]'
                      }`}
                    >
                      <Avatar src={st.authorPhoto} name={st.authorName} size="sm" />
                    </div>
                    {st.resharedFrom && (
                      <span className="px-1.5 py-0.5 rounded-full bg-black/55 text-[9px] text-white flex items-center gap-0.5">
                        <Repeat2 className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>

                  {st.type === 'text' && (
                    <div
                      className={`relative z-10 text-white text-xs font-semibold text-center line-clamp-4 px-1 ${getFontClass(
                        st.textStyle,
                      )}`}
                    >
                      {st.text}
                    </div>
                  )}

                  <div className="relative z-10 flex items-center justify-between gap-1 text-white">
                    <span className="text-xs font-bold truncate flex items-center gap-1 min-w-0">
                      <span className="truncate">{st.uid === currentUser.uid ? 'You' : st.authorName}</span>
                      <VerifiedBadge verified={st.uid === currentUser.uid ? currentUser.verified : st.authorVerified} size="xs" />
                    </span>
                    {st.uid === currentUser.uid && (
                      <span className="text-[10px] font-mono-tabular opacity-80 flex items-center gap-0.5">
                        <Eye className="w-3 h-3" /> {st.viewCount || 0}
                      </span>
                    )}
                  </div>
                </button>

                {st.uid === currentUser.uid && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteStatus(st.id)}
                    title="Delete status"
                    className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 z-20 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Live 10-Minute Auto-Updating Worldwide Music Feed */}
        <section className="space-y-3">
          <audio ref={feedAudioRef} onEnded={() => setFeedPlayingId('')} className="hidden" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0">
                <Radio className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#102A43] dark:text-white truncate">
                    Live Music Updates
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Auto 10m
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  All songs worldwide for your status posts
                  {liveMusicFeed?.regionsSynced?.length
                    ? ` · Synced ${liveMusicFeed.regionsSynced.join(', ')}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-[11px] font-mono-tabular font-semibold text-[#102A43] dark:text-[#87CEEB]">
                <Clock className="w-3 h-3" />
                {liveFeedCountdown}
              </span>
              <button
                type="button"
                disabled={liveFeedSyncing}
                onClick={() => void handleManualSyncLiveFeed()}
                className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${liveFeedSyncing ? 'animate-spin' : ''}`} />
                <span>{liveFeedSyncing ? 'Syncing' : 'Sync'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
            {(!liveMusicFeed || liveMusicFeed.tracks.length === 0) ? (
              <div className="w-full p-5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading worldwide music stream...
              </div>
            ) : (
              liveMusicFeed.tracks.slice(0, 24).map((tr) => {
                const playing = feedPlayingId === tr.id;
                return (
                  <div
                    key={tr.id}
                    className="w-48 sm:w-52 shrink-0 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between gap-2.5 shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-[#EAF7FC] dark:bg-[#16324F] shrink-0">
                        {tr.artworkUrl ? (
                          <img src={tr.artworkUrl} alt={tr.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB]">
                            <Music className="w-5 h-5" />
                          </div>
                        )}
                        {tr.previewUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              const audio = feedAudioRef.current;
                              if (!audio) return;
                              if (playing) {
                                audio.pause();
                                setFeedPlayingId('');
                              } else {
                                audio.src = tr.previewUrl!;
                                void audio.play().catch(() => {});
                                setFeedPlayingId(tr.id);
                              }
                            }}
                            aria-label={playing ? 'Pause preview' : 'Play preview'}
                            className="absolute inset-0 bg-black/35 hover:bg-black/50 text-white flex items-center justify-center transition-colors"
                          >
                            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                          </button>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">{tr.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{tr.artist}</div>
                        <div className="text-[10px] font-mono-tabular text-[#0284C7] dark:text-[#87CEEB] mt-0.5">
                          {[tr.country, tr.releaseYear].filter(Boolean).join(' · ') || 'Global'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (feedAudioRef.current) feedAudioRef.current.pause();
                        setFeedPlayingId('');
                        openComposerMode('image');
                        setSelectedTrack(tr);
                      }}
                      className="w-full py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[11px] font-semibold flex items-center justify-center gap-1 hover:opacity-90"
                    >
                      <Music className="w-3 h-3" />
                      <span>Use in Status</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Recent Updates List */}
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">Recent updates</h2>

          <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {announcements.map((ann) => (
              <div key={ann.id} className="p-4 flex items-start gap-3">
                <div className="w-11 h-11 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB] shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate">
                      {ann.title}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[#0284C7] dark:text-[#87CEEB] shrink-0">
                      {formatTimestampTime(ann.createdAt) || 'New'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">{ann.body}</p>
                </div>
              </div>
            ))}

            {filteredStatuses.length === 0 && announcements.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Camera className="w-8 h-8 mx-auto text-[#87CEEB]" />
                <div className="text-sm font-semibold text-[#102A43] dark:text-white">No recent status updates</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Share a photo, video, or text status update with your contacts.
                </p>
              </div>
            ) : (
              filteredStatuses.map((st) => (
                <button
                  key={`row_${st.id}`}
                  type="button"
                  onClick={() => void openStatus(st)}
                  className="w-full p-3.5 sm:p-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`p-0.5 rounded-full border-2 shrink-0 ${
                        st.closeFriendsOnly ? 'border-purple-400' : 'border-[#0284C7] dark:border-[#87CEEB]'
                      }`}
                    >
                      <Avatar src={st.authorPhoto} name={st.authorName} size="md" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{st.uid === currentUser.uid ? 'My status' : st.authorName}</span>
                          <VerifiedBadge verified={st.uid === currentUser.uid ? currentUser.verified : st.authorVerified} size="xs" />
                          {st.resharedFrom && <Repeat2 className="w-3.5 h-3.5 text-[#0284C7]" />}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
                          {formatRelativeAge(st.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {st.caption || st.text || (st.type === 'video' ? 'Video status' : 'Photo status')}
                        {st.musicTrack ? ` · ♪ ${st.musicTrack}` : ''}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Full-Screen Dark Status Editor matching IMG_7014 */}
      {showComposer && (
        <div
          className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between overflow-hidden"
          onTouchStart={(e) => {
            swipeFilterStartY.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            if (swipeFilterStartY.current === null) return;
            const endY = e.changedTouches[0]?.clientY ?? swipeFilterStartY.current;
            if (swipeFilterStartY.current - endY > 45) setShowFilterTray(true);
            else if (endY - swipeFilterStartY.current > 45) setShowFilterTray(false);
            swipeFilterStartY.current = null;
          }}
        >
          <input
            ref={filePickerRef}
            type="file"
            accept="image/*,video/*,.mp4,.mov,.m4v,.webm,.3gp,.mkv"
            onChange={(e) => {
              handleMediaPicked(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />

          {/* Top Bar: Close + 5 Circular Editor Tools (Music, Crop/Rotate, Sticker, Aa, Draw) */}
          <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2 relative z-30 bg-gradient-to-b from-black/80 to-transparent">
            <button
              type="button"
              onClick={() => setShowComposer(false)}
              aria-label="Discard status"
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowMusicPicker((v) => !v);
                  setShowStickerTray(false);
                  setEditingOverlayText(false);
                }}
                title="Worldwide Music & Spotify / Audio Upload"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                  selectedTrack || showMusicPicker ? 'bg-[#0284C7] text-white' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                <Music className="w-4.5 h-4.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (compType === 'image') {
                    setRotationDeg((r) => (r + 90) % 360);
                  } else {
                    filePickerRef.current?.click();
                  }
                }}
                title={compType === 'image' ? 'Rotate photo 90°' : 'Pick photo / video'}
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
              >
                <Crop className="w-4.5 h-4.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!textOverlay) {
                    setTextOverlay({
                      text: '',
                      color: '#FFFFFF',
                      style: 'sans',
                      xPct: 50,
                      yPct: 50,
                      size: 'md',
                    });
                  }
                  setEditingOverlayText((v) => !v);
                  setShowMusicPicker(false);
                  setShowStickerTray(false);
                }}
                title="Add text onto photo or status"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                  textOverlay?.text || editingOverlayText ? 'bg-[#0284C7] text-white' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                <Type className="w-4.5 h-4.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowStickerTray((v) => !v);
                  setShowMusicPicker(false);
                  setEditingOverlayText(false);
                }}
                title="Add sticker"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                  selectedSticker || showStickerTray ? 'bg-[#0284C7] text-white' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                <StickerIcon className="w-4.5 h-4.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const order: Array<'sans' | 'serif' | 'mono'> = ['sans', 'serif', 'mono'];
                  const nextStyle = order[(order.indexOf(textStyle) + 1) % order.length];
                  setTextStyle(nextStyle);
                  if (textOverlay) {
                    setTextOverlay({ ...textOverlay, style: nextStyle });
                  }
                  if (compType === 'text') {
                    setBgColor(BG_PALETTE[(BG_PALETTE.indexOf(bgColor) + 1) % BG_PALETTE.length]);
                  }
                }}
                title="Typography & Backdrop"
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-sm font-bold"
              >
                Aa
              </button>

              <button
                type="button"
                onClick={() => setDrawActive((v) => !v)}
                title="Freehand draw"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                  drawActive ? 'bg-[#0284C7] text-white' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                <Pencil className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>

          {/* Center Canvas Stage */}
          <div
            ref={stageContainerRef}
            onPointerMove={(e) => {
              if (!draggingOverlayRef.current || !stageContainerRef.current || !textOverlay) return;
              const rect = stageContainerRef.current.getBoundingClientRect();
              const xPct = Math.max(12, Math.min(88, ((e.clientX - rect.left) / rect.width) * 100));
              const yPct = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
              setTextOverlay((prev) => (prev ? { ...prev, xPct, yPct } : null));
            }}
            onPointerUp={() => {
              draggingOverlayRef.current = false;
            }}
            onPointerLeave={() => {
              draggingOverlayRef.current = false;
            }}
            className="flex-1 relative flex items-center justify-center px-4 overflow-hidden"
          >
            {compType === 'text' ? (
              <div
                className="w-full max-w-md h-[56vh] rounded-3xl flex flex-col items-center justify-center p-6 shadow-2xl transition-colors relative"
                style={{ backgroundColor: bgColor, filter: getFilterCss(selectedFilter) }}
              >
                <textarea
                  rows={5}
                  maxLength={600}
                  value={textBody}
                  onChange={(e) => setTextBody(e.target.value)}
                  placeholder="Type a status update..."
                  className={`w-full bg-transparent text-white placeholder:text-white/60 text-center text-2xl font-bold focus:outline-none resize-none ${getFontClass(
                    textStyle,
                  )}`}
                />
              </div>
            ) : mediaPreviewUrl ? (
              compType === 'video' ? (
                <video
                  src={mediaPreviewUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  preload="metadata"
                  style={{ filter: getFilterCss(selectedFilter) }}
                  className="max-h-[60vh] max-w-full rounded-2xl object-contain"
                />
              ) : (
                <img
                  src={mediaPreviewUrl}
                  alt="Preview"
                  style={{
                    filter: getFilterCss(selectedFilter),
                    transform: `rotate(${rotationDeg}deg)`,
                  }}
                  className="max-h-[60vh] max-w-full rounded-2xl object-contain transition-transform"
                />
              )
            ) : (
              <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#121B22] p-8 text-center space-y-4">
                <Camera className="w-10 h-10 mx-auto text-[#87CEEB]" />
                <div className="text-sm font-semibold">Add a photo or video</div>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => filePickerRef.current?.click()}
                    className="px-4 py-2 rounded-full bg-[#0284C7] text-white text-xs font-semibold"
                  >
                    Choose Photo / Video
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompType('text')}
                    className="px-4 py-2 rounded-full bg-white/10 text-white text-xs font-semibold"
                  >
                    Switch to Text
                  </button>
                </div>
              </div>
            )}

            {/* Freehand Draw Overlay */}
            <canvas
              ref={drawCanvasRef}
              width={720}
              height={1280}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerLeave={handleDrawPointerUp}
              className={`absolute inset-0 w-full h-full touch-none ${
                drawActive ? 'pointer-events-auto cursor-crosshair z-20' : 'pointer-events-none z-10'
              }`}
            />

            {/* Draggable Styled Text Overlay directly on Image/Video */}
            {textOverlay && textOverlay.text && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  draggingOverlayRef.current = true;
                }}
                onClick={() => setEditingOverlayText(true)}
                style={{
                  left: `${textOverlay.xPct}%`,
                  top: `${textOverlay.yPct}%`,
                  color: textOverlay.color,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute z-25 px-4 py-2 rounded-2xl bg-black/45 backdrop-blur-xs border border-white/15 cursor-move select-none text-center max-w-[82%] shadow-xl ${getFontClass(
                  textOverlay.style,
                )} ${
                  textOverlay.size === 'lg'
                    ? 'text-2xl sm:text-3xl font-extrabold'
                    : textOverlay.size === 'sm'
                      ? 'text-sm font-semibold'
                      : 'text-lg sm:text-xl font-bold'
                }`}
              >
                {textOverlay.text}
              </div>
            )}

            {/* Text Overlay Editor Popover */}
            {editingOverlayText && textOverlay && (
              <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 w-[92%] max-w-sm rounded-2xl bg-[#1A242B]/95 backdrop-blur-md border border-white/15 p-3.5 space-y-3 shadow-2xl">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Text on Image (drag text on stage to move)</span>
                  <button type="button" onClick={() => setEditingOverlayText(false)}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="text"
                  autoFocus
                  maxLength={140}
                  value={textOverlay.text}
                  onChange={(e) => setTextOverlay({ ...textOverlay, text: e.target.value })}
                  placeholder="Write text overlay onto image..."
                  className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {DRAW_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setTextOverlay({ ...textOverlay, color: col })}
                        style={{ backgroundColor: col }}
                        className={`w-5 h-5 rounded-full border-2 ${
                          textOverlay.color === col ? 'border-white scale-115' : 'border-transparent'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {(['sm', 'md', 'lg'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setTextOverlay({ ...textOverlay, size: sz })}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                          textOverlay.size === sz ? 'bg-[#0284C7] text-white' : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                    {(['sans', 'serif', 'mono'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTextOverlay({ ...textOverlay, style: st })}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold capitalize ${
                          textOverlay.style === st ? 'bg-[#0284C7] text-white' : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTextOverlay(null);
                      setEditingOverlayText(false);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-red-500/20 text-red-300 text-xs font-semibold"
                  >
                    Remove text
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingOverlayText(false)}
                    className="px-4 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* Selected Music Pill */}
            {selectedTrack && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-black/75 border border-white/15 text-xs font-medium flex items-center gap-2 max-w-[85%]">
                {selectedTrack.artworkUrl ? (
                  <img src={selectedTrack.artworkUrl} alt={selectedTrack.title} className="w-5 h-5 rounded-full object-cover shrink-0" />
                ) : (
                  <Music className="w-3.5 h-3.5 text-[#87CEEB] shrink-0" />
                )}
                <span className="truncate">
                  {selectedTrack.title} — {selectedTrack.artist}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    stopPickerAudio();
                    setSelectedTrack(null);
                  }}
                >
                  <X className="w-3.5 h-3.5 opacity-75" />
                </button>
              </div>
            )}

            {selectedSticker && (
              <div className="absolute bottom-6 right-6 z-20 flex flex-col items-end gap-1">
                <img
                  src={selectedSticker.imageUrl}
                  alt={selectedSticker.name}
                  className="w-24 h-24 object-contain drop-shadow-xl"
                />
                <button
                  type="button"
                  onClick={() => setSelectedSticker(null)}
                  className="px-2 py-0.5 rounded-full bg-black/70 text-[10px]"
                >
                  Remove
                </button>
              </div>
            )}

            {/* Draw Color Palette Toolbar */}
            {drawActive && (
              <div className="absolute left-4 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-2 bg-black/70 p-2 rounded-full border border-white/15">
                {DRAW_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDrawColor(c)}
                    className={`w-6 h-6 rounded-full border-2 ${drawColor === c ? 'border-white scale-115' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <button
                  type="button"
                  onClick={clearDrawing}
                  title="Clear strokes"
                  className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center text-white"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Worldwide Music Picker + Spotify Link + Upload Song Sheet */}
            {showMusicPicker && (
              <div className="absolute top-2 right-2 sm:right-4 z-35 w-[94%] max-w-sm rounded-2xl bg-[#162028] border border-white/15 p-3.5 space-y-3 shadow-2xl">
                <audio
                  ref={pickerAudioRef}
                  onEnded={() => setPreviewPlayingId('')}
                  className="hidden"
                />
                <input
                  ref={audioUploadRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.wav,.ogg"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setMusicLinkLoading(true);
                    setMusicPickerError(null);
                    try {
                      const up = await uploadMediaFile(file, file.name);
                      const cleanName = file.name.replace(/\.[^/.]+$/, '');
                      setSelectedTrack({
                        id: `upload_${Date.now()}`,
                        title: cleanName,
                        artist: 'Uploaded Audio',
                        previewUrl: up.mediaUrl,
                        provider: 'upload',
                      });
                      stopPickerAudio();
                      setShowMusicPicker(false);
                    } catch (err) {
                      setMusicPickerError(err instanceof Error ? err.message : 'Audio upload failed.');
                    } finally {
                      setMusicLinkLoading(false);
                      e.target.value = '';
                    }
                  }}
                />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Music className="w-4 h-4 text-[#87CEEB]" />
                    <span>Worldwide Music</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      stopPickerAudio();
                      setShowMusicPicker(false);
                    }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Mode Tabs: Live 10m | Worldwide Search | Spotify / Link | Upload */}
                <div className="grid grid-cols-4 gap-1 bg-white/5 p-1 rounded-xl text-[11px] font-semibold">
                  {(
                    [
                      { id: 'live', label: 'Live 10m' },
                      { id: 'browse', label: 'All World' },
                      { id: 'link', label: 'Link' },
                      { id: 'upload', label: 'Upload' },
                    ] as const
                  ).map((tb) => (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() => {
                        setMusicTab(tb.id);
                        setMusicPickerError(null);
                      }}
                      className={`py-1.5 rounded-lg transition-colors ${
                        musicTab === tb.id ? 'bg-[#0284C7] text-white' : 'text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {tb.label}
                    </button>
                  ))}
                </div>

                {musicPickerError && (
                  <div className="text-[11px] text-red-400 bg-red-500/10 px-2.5 py-1.5 rounded-xl">
                    {musicPickerError}
                  </div>
                )}

                {musicTab === 'live' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-300 bg-white/5 px-2.5 py-1.5 rounded-xl">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        Auto-uploads worldwide songs every 10m
                      </span>
                      <button
                        type="button"
                        disabled={liveFeedSyncing}
                        onClick={() => void handleManualSyncLiveFeed()}
                        className="text-[#87CEEB] font-semibold inline-flex items-center gap-1 hover:underline"
                      >
                        <RefreshCw className={`w-3 h-3 ${liveFeedSyncing ? 'animate-spin' : ''}`} />
                        <span>{liveFeedCountdown}</span>
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                      {!liveMusicFeed || liveMusicFeed.tracks.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">
                          Syncing live worldwide songs...
                        </div>
                      ) : (
                        liveMusicFeed.tracks.map((tr) => {
                          const isSelected = selectedTrack?.id === tr.id;
                          const isPlaying = previewPlayingId === tr.id;
                          return (
                            <div
                              key={tr.id}
                              className={`flex items-center justify-between gap-2 p-2 rounded-xl transition-colors ${
                                isSelected ? 'bg-[#0284C7]/40 border border-[#87CEEB]/40' : 'bg-white/5 hover:bg-white/10'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTrack(tr);
                                  stopPickerAudio();
                                  setShowMusicPicker(false);
                                }}
                                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                              >
                                {tr.artworkUrl ? (
                                  <img
                                    src={tr.artworkUrl}
                                    alt={tr.title}
                                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-[#0284C7]/30 flex items-center justify-center shrink-0">
                                    <Music className="w-4 h-4 text-[#87CEEB]" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-white truncate">{tr.title}</div>
                                  <div className="text-[10px] text-slate-300 truncate">
                                    {tr.artist}
                                    {tr.country ? ` · ${tr.country}` : ''}
                                    {tr.releaseYear ? ` • ${tr.releaseYear}` : ''}
                                  </div>
                                </div>
                              </button>

                              {tr.previewUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const audio = pickerAudioRef.current;
                                    if (!audio) return;
                                    if (isPlaying) {
                                      stopPickerAudio();
                                    } else {
                                      audio.src = tr.previewUrl!;
                                      void audio.play().catch(() => {});
                                      setPreviewPlayingId(tr.id);
                                    }
                                  }}
                                  title={isPlaying ? 'Pause preview' : 'Preview 30s'}
                                  className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
                                >
                                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {musicTab === 'browse' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={musicQuery}
                          onChange={(e) => setMusicQuery(e.target.value)}
                          placeholder="Search any song or artist (old & new)..."
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1 bg-white/10 rounded-xl px-2 py-1.5">
                        <Globe className="w-3.5 h-3.5 text-[#87CEEB]" />
                        <select
                          value={musicCountry}
                          onChange={(e) => {
                            const cc = e.target.value;
                            setMusicCountry(cc);
                            void updateMyProfile({ countryCode: cc }).catch(() => {});
                          }}
                          className="bg-transparent text-[11px] font-semibold text-white focus:outline-none"
                        >
                          {WORLDWIDE_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code} className="bg-[#162028] text-white">
                              {c.code}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'All Eras' },
                          { id: 'latest', label: 'Latest Hits' },
                          { id: 'classic', label: 'Old / Classics' },
                        ] as const
                      ).map((er) => (
                        <button
                          key={er.id}
                          type="button"
                          onClick={() => setMusicEra(er.id)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                            musicEra === er.id ? 'bg-[#87CEEB] text-[#102A43]' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {er.label}
                        </button>
                      ))}
                    </div>

                    <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
                      {musicLoading ? (
                        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                          <Loader2 className="w-4 h-4 animate-spin text-[#87CEEB]" />
                          <span>Loading songs for {musicCountry}...</span>
                        </div>
                      ) : musicResults.length === 0 ? (
                        <div className="py-5 text-center text-xs text-slate-400">
                          No songs matched. Try another search or paste a Spotify link.
                        </div>
                      ) : (
                        musicResults.map((tr) => {
                          const isSelected = selectedTrack?.id === tr.id;
                          const isPlaying = previewPlayingId === tr.id;
                          return (
                            <div
                              key={tr.id}
                              className={`flex items-center justify-between gap-2 p-2 rounded-xl transition-colors ${
                                isSelected ? 'bg-[#0284C7]/40 border border-[#87CEEB]/40' : 'bg-white/5 hover:bg-white/10'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTrack(tr);
                                  stopPickerAudio();
                                  setShowMusicPicker(false);
                                }}
                                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                              >
                                {tr.artworkUrl ? (
                                  <img
                                    src={tr.artworkUrl}
                                    alt={tr.title}
                                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-[#0284C7]/30 flex items-center justify-center shrink-0">
                                    <Music className="w-4 h-4 text-[#87CEEB]" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-white truncate">{tr.title}</div>
                                  <div className="text-[10px] text-slate-300 truncate">
                                    {tr.artist}
                                    {tr.releaseYear ? ` • ${tr.releaseYear}` : ''}
                                  </div>
                                </div>
                              </button>

                              {tr.previewUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const audio = pickerAudioRef.current;
                                    if (!audio) return;
                                    if (isPlaying) {
                                      stopPickerAudio();
                                    } else {
                                      audio.src = tr.previewUrl!;
                                      void audio.play().catch(() => {});
                                      setPreviewPlayingId(tr.id);
                                    }
                                  }}
                                  title={isPlaying ? 'Pause preview' : 'Preview 30s'}
                                  className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
                                >
                                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {musicTab === 'link' && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-slate-300">
                      Paste any Spotify, Apple Music, or SoundCloud track link to attach artwork, title, and playable preview.
                    </p>
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="url"
                          value={musicLinkInput}
                          onChange={(e) => setMusicLinkInput(e.target.value)}
                          placeholder="https://open.spotify.com/track/..."
                          className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={musicLinkLoading || !musicLinkInput.trim()}
                        onClick={async () => {
                          setMusicLinkLoading(true);
                          setMusicPickerError(null);
                          try {
                            const resolved = await resolveMusicLinkApi(musicLinkInput.trim());
                            setSelectedTrack(resolved);
                            stopPickerAudio();
                            setShowMusicPicker(false);
                          } catch (err) {
                            setMusicPickerError(err instanceof Error ? err.message : 'Unable to load link.');
                          } finally {
                            setMusicLinkLoading(false);
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {musicLinkLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Attach'}
                      </button>
                    </div>
                  </div>
                )}

                {musicTab === 'upload' && (
                  <div className="space-y-2.5 py-2 text-center">
                    <p className="text-[11px] text-slate-300">
                      Upload any song or audio file (.mp3, .m4a, .wav, .ogg) directly from your device.
                    </p>
                    <button
                      type="button"
                      disabled={musicLinkLoading}
                      onClick={() => audioUploadRef.current?.click()}
                      className="w-full py-2.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {musicLinkLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      <span>{musicLinkLoading ? 'Uploading audio...' : 'Choose Song File'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Sticker Tray */}
            {showStickerTray && (
              <div className="absolute top-2 right-4 z-30 w-64 max-h-60 overflow-y-auto rounded-2xl bg-[#1A242B] border border-white/15 p-3 space-y-2 shadow-2xl">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Stickers</span>
                  <button type="button" onClick={() => setShowStickerTray(false)}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {stickers.map((stk) => (
                    <button
                      key={stk.id}
                      type="button"
                      onClick={() => {
                        setSelectedSticker({ imageUrl: stk.imageUrl, name: stk.name });
                        setShowStickerTray(false);
                      }}
                      className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 flex items-center justify-center"
                    >
                      <img src={stk.imageUrl} alt={stk.name} className="w-14 h-14 object-contain" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Controls matching IMG_7014 */}
          <div className="px-3 sm:px-5 pb-5 pt-2 bg-gradient-to-t from-black via-black/90 to-transparent space-y-3 relative z-30">
            {posting && uploadProgress !== null && (
              <div className="max-w-lg mx-auto space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#87CEEB]">
                  <span>Uploading {compType === 'video' ? 'video' : 'media'}...</span>
                  <span className="font-mono-tabular">{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0284C7] transition-[width] duration-150"
                    style={{ width: `${Math.max(4, uploadProgress)}%` }}
                  />
                </div>
              </div>
            )}
            {error && <div className="text-center text-xs text-red-400 font-medium">{error}</div>}

            {/* Swipe up for filters trigger + expandable strip */}
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFilterTray((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/85 hover:text-white"
              >
                <ChevronUp className={`w-4 h-4 transition-transform ${showFilterTray ? 'rotate-180' : ''}`} />
                <span>{showFilterTray ? 'Hide filters' : `Swipe up for filters (${selectedFilter})`}</span>
              </button>

              {showFilterTray && (
                <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1">
                  {STATUS_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                        selectedFilter === f.id ? 'bg-[#0284C7] text-white' : 'bg-white/15 text-white/80'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Mentions Dropdown */}
            {showMentions && (
              <div className="max-w-lg mx-auto rounded-2xl bg-[#1A242B] border border-white/15 p-2 max-h-40 overflow-y-auto space-y-1">
                {contacts.length === 0 ? (
                  <div className="text-xs text-slate-400 px-2 py-2">No saved contacts to mention yet.</div>
                ) : (
                  contacts.map((c) => (
                    <button
                      key={c.contactUid}
                      type="button"
                      onClick={() => insertMention(c.displayName)}
                      className="w-full px-3 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs text-left"
                    >
                      <Avatar src={c.photoURL} name={c.displayName} size="sm" />
                      <span className="font-semibold">{c.displayName}</span>
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Caption Pill Bar (+ Add Media on left, Caption input, @ Mention on right) */}
            <div className="max-w-lg mx-auto flex items-center gap-2 rounded-full bg-[#1C2730] border border-white/10 px-2 py-1.5">
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                title="Add or change photo/video"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
              <input
                type="text"
                maxLength={200}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption..."
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none px-1"
              />
              <button
                type="button"
                onClick={() => setShowMentions((v) => !v)}
                title="Mention contact"
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  showMentions ? 'bg-[#0284C7] text-white' : 'bg-white/10 hover:bg-white/20'
                }`}
              >
                <AtSign className="w-4 h-4" />
              </button>
            </div>

            {/* Bottom Privacy Pills + Send Button */}
            <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setShowExcludeModal(true)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                    !closeFriendsOnly ? 'bg-[#1C2730] border border-white/20 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-[#87CEEB]" />
                  <span>Status ({excludedUids.length} excluded)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCloseFriendsOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                    closeFriendsOnly ? 'bg-purple-600 text-white' : 'bg-[#1C2730] text-slate-200 border border-white/10'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-purple-300" />
                  <span>Close friends</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCloseFriendsModal(true)}
                  className="px-2.5 py-1.5 rounded-full bg-white/10 text-[11px] font-semibold text-slate-300 hover:bg-white/20 whitespace-nowrap"
                >
                  Edit list ({currentUser.closeFriendUids?.length || 0})
                </button>
              </div>

              <button
                type="button"
                disabled={posting}
                onClick={() => void handlePost()}
                aria-label="Send status"
                className="w-11 h-11 rounded-full bg-[#0284C7] hover:opacity-95 text-white flex items-center justify-center shrink-0 disabled:opacity-60"
              >
                {posting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exclude Contacts Modal */}
      {showExcludeModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowExcludeModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Hide Status From Contacts
              </h3>
              <button type="button" onClick={() => setShowExcludeModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {contacts.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No contacts saved yet.</div>
              ) : (
                contacts.map((c) => {
                  const excluded = excludedUids.includes(c.contactUid);
                  return (
                    <button
                      key={c.contactUid}
                      type="button"
                      onClick={() =>
                        setExcludedUids((prev) =>
                          excluded ? prev.filter((id) => id !== c.contactUid) : [...prev, c.contactUid],
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-[#102A43] dark:text-white">{c.displayName}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center ${
                          excluded ? 'bg-red-500 text-white' : 'border border-slate-400 dark:border-slate-500'
                        }`}
                      >
                        {excluded && <X className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setCloseFriendsOnly(false);
                setShowExcludeModal(false);
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
            >
              Done ({excludedUids.length} excluded)
            </button>
          </div>
        </div>
      )}

      {/* Close Friends Editor Modal */}
      {showCloseFriendsModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCloseFriendsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">Close Friends</h3>
              <button type="button" onClick={() => setShowCloseFriendsModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {contacts.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">Add contacts first to select close friends.</div>
              ) : (
                contacts.map((c) => {
                  const isCf = closeFriendsDraft.includes(c.contactUid);
                  return (
                    <button
                      key={c.contactUid}
                      type="button"
                      onClick={() =>
                        setCloseFriendsDraft((prev) =>
                          isCf ? prev.filter((id) => id !== c.contactUid) : [...prev, c.contactUid],
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-[#102A43] dark:text-white">{c.displayName}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center ${
                          isCf ? 'bg-purple-600 text-white' : 'border border-slate-400 dark:border-slate-500'
                        }`}
                      >
                        {isCf && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveCloseFriends()}
              className="w-full min-h-[42px] rounded-xl bg-purple-600 text-white text-xs font-semibold"
            >
              Save Close Friends ({closeFriendsDraft.length})
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Status Viewer matching IMG_7024 */}
      {viewingStatus && (
        <div
          onPointerDown={() => setViewerPaused(true)}
          onPointerUp={() => setViewerPaused(false)}
          onPointerCancel={() => setViewerPaused(false)}
          onTouchStart={(e) => {
            viewerSwipeStartY.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            if (viewerSwipeStartY.current === null) return;
            const endY = e.changedTouches[0]?.clientY ?? viewerSwipeStartY.current;
            if (endY - viewerSwipeStartY.current > 85) {
              setViewingStatus(null);
            }
            viewerSwipeStartY.current = null;
          }}
          className="fixed inset-0 z-50 bg-black flex flex-col justify-between text-white overflow-hidden select-none"
        >
          {/* Ambient Blurred Edge-to-Edge Backdrop matching IMG_7024 */}
          {viewingStatus.type === 'image' && viewingStatus.mediaUrl ? (
            <img
              src={viewingStatus.mediaUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-55 pointer-events-none"
            />
          ) : (
            <div
              className="absolute inset-0 pointer-events-none opacity-65"
              style={{
                background: `radial-gradient(circle at center, ${viewingStatus.bgColor || '#0284C7'} 0%, #05080B 80%)`,
              }}
            />
          )}
          <div className="absolute inset-0 bg-black/25 pointer-events-none" />

          {viewingStatus.musicPreviewUrl && (
            <audio ref={viewerAudioRef} src={viewingStatus.musicPreviewUrl} loop muted={viewerMuted} className="hidden" />
          )}

          {/* Top Progress + Author Bar */}
          <div className="px-3 sm:px-5 pt-3 pb-2 space-y-2.5 bg-gradient-to-b from-black/70 via-black/35 to-transparent relative z-20">
            <div className="flex items-center gap-1.5">
              {authorStatuses.map((seg, idx) => {
                const widthPct = idx < activeSlideIdx ? 100 : idx === activeSlideIdx ? slideProgress : 0;
                return (
                  <div key={seg.id} className="h-[2.5px] flex-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-[width] duration-75 ease-linear"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setViewingStatus(null)}
                  aria-label="Close status"
                  className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <Avatar src={viewingStatus.authorPhoto} name={viewingStatus.authorName} size="sm" />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm truncate flex items-center gap-1.5">
                    <span className="truncate">{viewingStatus.uid === currentUser.uid ? 'My status' : viewingStatus.authorName}</span>
                    <VerifiedBadge
                      verified={viewingStatus.uid === currentUser.uid ? currentUser.verified : viewingStatus.authorVerified}
                      size="xs"
                    />
                    {viewingStatus.closeFriendsOnly && (
                      <span className="px-1.5 py-0.5 rounded-full bg-purple-600 text-[9px] font-bold">Close</span>
                    )}
                  </div>
                  <div className="text-xs text-white/80 font-mono-tabular flex items-center gap-1.5">
                    <span>{formatRelativeAge(viewingStatus.createdAt)}</span>
                    {viewingStatus.resharedFrom && (
                      <span className="inline-flex items-center gap-1 text-[#87CEEB]">
                        • <Repeat2 className="w-3 h-3" /> Reshared
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {viewingStatus.musicPreviewUrl && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setViewerMuted((m) => !m);
                    }}
                    title={viewerMuted ? 'Unmute song' : 'Mute song'}
                    className="w-9 h-9 rounded-full bg-black/40 border border-white/25 hover:bg-white/15 flex items-center justify-center"
                  >
                    {viewerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#87CEEB]" />}
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowViewerMenu((v) => !v);
                    }}
                    aria-label="Status options"
                    className="w-9 h-9 rounded-full border border-white/30 bg-black/30 hover:bg-white/15 flex items-center justify-center"
                  >
                    <MoreHorizontal className="w-5 h-5" />
                  </button>
                  {showViewerMenu && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-11 w-48 rounded-2xl bg-[#1F2C34] border border-white/10 shadow-xl p-1.5 space-y-1 z-30"
                    >
                      <button
                        type="button"
                        onClick={() => void handleReshareStatus(viewingStatus)}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-white/10"
                      >
                        <Repeat2 className="w-4 h-4 text-[#87CEEB]" /> Reshare to My Status
                      </button>
                      {viewingStatus.uid === currentUser.uid ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setShowViewerMenu(false);
                              setShowViewersDrawer((v) => !v);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-white/10"
                          >
                            <Eye className="w-4 h-4 text-[#87CEEB]" /> Viewers ({viewingStatus.viewers?.length || 0})
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteStatus(viewingStatus.id)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-red-400 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" /> Delete status
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setShowViewerMenu(false);
                            setReportStatusTarget(viewingStatus);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-red-400 hover:bg-red-500/10"
                        >
                          <Flag className="w-4 h-4" /> Report status
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Main Full-Screen Media & Text Overlay Stage */}
          <div className="flex-1 relative flex flex-col items-center justify-center overflow-hidden z-10">
            {authorStatuses.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous status"
                  onClick={() => stepSlide(-1)}
                  className="absolute inset-y-0 left-0 w-1/4 z-20 cursor-pointer"
                />
                <button
                  type="button"
                  aria-label="Next status"
                  onClick={() => stepSlide(1)}
                  className="absolute inset-y-0 right-0 w-1/4 z-20 cursor-pointer"
                />
              </>
            )}

            {viewingStatus.musicTrack && (
              <div className="mb-2 px-3.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs flex items-center gap-2 relative z-25 max-w-[85%]">
                {viewingStatus.musicArtwork ? (
                  <img
                    src={viewingStatus.musicArtwork}
                    alt={viewingStatus.musicTrack}
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <Music className="w-3.5 h-3.5 text-[#87CEEB] shrink-0" />
                )}
                <span className="truncate font-medium">{viewingStatus.musicTrack}</span>
                {viewingStatus.musicSourceUrl && (
                  <a
                    href={viewingStatus.musicSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-[10px] font-bold text-[#87CEEB] hover:underline shrink-0"
                  >
                    Open
                  </a>
                )}
              </div>
            )}

            <div className="relative w-full h-full flex items-center justify-center">
              {viewingStatus.type === 'text' && (
                <div
                  className={`mx-4 max-w-xl w-full p-10 rounded-3xl text-center text-2xl sm:text-3xl font-bold shadow-2xl ${getFontClass(
                    viewingStatus.textStyle,
                  )}`}
                  style={{
                    backgroundColor: viewingStatus.bgColor || '#102A43',
                    filter: getFilterCss(viewingStatus.filter),
                  }}
                >
                  {viewingStatus.text}
                </div>
              )}
              {viewingStatus.type === 'image' && viewingStatus.mediaUrl && (
                <img
                  src={viewingStatus.mediaUrl}
                  alt="Status"
                  style={{ filter: getFilterCss(viewingStatus.filter) }}
                  className="w-full max-w-3xl max-h-[75vh] object-contain drop-shadow-2xl"
                />
              )}
              {viewingStatus.type === 'video' && viewingStatus.mediaUrl && (
                <video
                  src={viewingStatus.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  muted={viewerMuted}
                  style={{ filter: getFilterCss(viewingStatus.filter) }}
                  className="w-full max-w-3xl max-h-[75vh] object-contain relative z-25"
                />
              )}

              {viewingStatus.textOverlay && viewingStatus.textOverlay.text && (
                <div
                  style={{
                    left: `${viewingStatus.textOverlay.xPct}%`,
                    top: `${viewingStatus.textOverlay.yPct}%`,
                    color: viewingStatus.textOverlay.color,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className={`absolute z-25 px-4 py-2 rounded-2xl bg-black/50 backdrop-blur-xs text-center max-w-[84%] shadow-xl pointer-events-none ${getFontClass(
                    viewingStatus.textOverlay.style,
                  )} ${
                    viewingStatus.textOverlay.size === 'lg'
                      ? 'text-2xl sm:text-3xl font-extrabold'
                      : viewingStatus.textOverlay.size === 'sm'
                        ? 'text-sm font-semibold'
                        : 'text-lg sm:text-xl font-bold'
                  }`}
                >
                  {viewingStatus.textOverlay.text}
                </div>
              )}

              {viewingStatus.stickerOverlay && (
                <img
                  src={viewingStatus.stickerOverlay.imageUrl}
                  alt={viewingStatus.stickerOverlay.name}
                  className="w-24 h-24 object-contain absolute bottom-6 right-6 drop-shadow-xl pointer-events-none z-25"
                />
              )}
            </div>
          </div>

          {/* Bottom Reply & Reactions matching IMG_7024 */}
          <div className="px-4 pb-6 pt-4 bg-gradient-to-t from-black/80 via-black/45 to-transparent space-y-3 relative z-20">
            {toast && <div className="text-center text-xs font-semibold text-[#87CEEB]">{toast}</div>}
            {viewingStatus.caption && (
              <p className="text-center text-base font-medium text-white max-w-xl mx-auto drop-shadow">
                {viewingStatus.caption}
              </p>
            )}

            {viewingStatus.uid === currentUser.uid ? (
              <div className="max-w-md mx-auto">
                <button
                  type="button"
                  onClick={() => setShowViewersDrawer((v) => !v)}
                  className="mx-auto px-4 py-2 rounded-full bg-white/15 hover:bg-white/20 text-xs font-semibold flex items-center gap-2 backdrop-blur-md"
                >
                  <Eye className="w-4 h-4 text-[#87CEEB]" />
                  <span>Viewed by {viewingStatus.viewers?.length || 0}</span>
                </button>
                {showViewersDrawer && (
                  <div className="mt-3 bg-[#1F2C34] rounded-2xl p-3.5 max-h-36 overflow-y-auto space-y-2 border border-white/10">
                    {!viewingStatus.viewers || viewingStatus.viewers.length === 0 ? (
                      <div className="text-xs text-slate-300 text-center">No viewers yet.</div>
                    ) : (
                      viewingStatus.viewers.map((v) => (
                        <div key={v.uid} className="flex items-center justify-between text-xs">
                          <span className="font-medium">{v.displayName}</span>
                          <span>{v.reaction || 'Viewed'}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-lg mx-auto flex items-center gap-2.5">
                <div className="flex-1 flex items-center gap-2 rounded-full bg-white/20 backdrop-blur-md border border-white/15 pl-4 pr-2.5 py-1.5">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && replyText.trim()) {
                        e.preventDefault();
                        void handleReactOrReply();
                      }
                    }}
                    placeholder="Reply"
                    className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-white/80 focus:outline-none py-1"
                  />
                  {replyText.trim() ? (
                    <button
                      type="button"
                      onClick={() => void handleReactOrReply()}
                      aria-label="Send reply"
                      className="w-8 h-8 rounded-full bg-[#87CEEB] text-[#102A43] flex items-center justify-center shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      {['😍', '😂', '😮'].map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => void handleReactOrReply(em)}
                          className="w-8 h-8 rounded-full hover:bg-white/15 text-lg flex items-center justify-center transition-transform hover:scale-110"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleReactOrReply('❤️', true)}
                  aria-label="Like status"
                  className="w-11 h-11 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/15 flex items-center justify-center shrink-0 transition-transform active:scale-95"
                >
                  <Heart
                    className={`w-5 h-5 ${
                      heartedIds.has(viewingStatus.id) ? 'fill-rose-500 text-rose-500' : 'text-white'
                    }`}
                  />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {reportStatusTarget && (
        <ReportModal
          open={Boolean(reportStatusTarget)}
          reporterId={currentUser.uid}
          targetType="user"
          targetId={reportStatusTarget.uid}
          targetLabel={`${reportStatusTarget.authorName}'s Status`}
          reportedExcerpt={(reportStatusTarget.caption || reportStatusTarget.text || 'Status media').slice(0, 300)}
          onClose={() => setReportStatusTarget(null)}
          onSubmitted={() => {
            flash('Status reported');
          }}
        />
      )}
    </div>
  );
};
