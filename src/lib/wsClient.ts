import { getSessionToken } from './apiClient';
import { safeRandomUUID, safeStorageGet, safeStorageSet } from './browserCompat';

export type WsEventHandler = (payload: Record<string, unknown>) => void;

class MeetYouWsClient {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<WsEventHandler>>();
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempt = 0;
  private shouldConnect = false;
  private hasAuthenticatedOnce = false;
  private lastPongAt = 0;
  private deviceId: string;
  public connected = false;
  public onlineUids = new Set<string>();

  constructor() {
    let savedId = safeStorageGet('meetyou_device_id', 'session') || '';
    if (!savedId) {
      savedId = safeRandomUUID();
      safeStorageSet('meetyou_device_id', savedId, 'session');
    }
    this.deviceId = savedId;

    if (typeof window !== 'undefined') {
      const handleWake = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        if (this.shouldConnect && getSessionToken() && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
          this.reconnectAttempt = 0;
          void this.connect();
        } else if (this.shouldConnect && this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(JSON.stringify({ event: 'ping' }));
          } catch {
            // ignore
          }
          this.emitLocal('ws:reconnected', {});
        }
      };
      window.addEventListener('online', handleWake);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleWake);
      }
    }
  }

  getDeviceId(): string {
    return this.deviceId;
  }

  async connect(explicitToken?: string): Promise<void> {
    this.shouldConnect = true;
    const token = explicitToken || getSessionToken();
    if (!token) return;

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.lastPongAt = Date.now();
      const latestToken = explicitToken || getSessionToken();
      if (!latestToken) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify({ event: 'auth', token: latestToken, deviceId: this.deviceId }));
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          if (Date.now() - this.lastPongAt > 65000) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            return;
          }
          ws.send(JSON.stringify({ event: 'ping' }));
        }
      }, 22000);
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(String(evt.data)) as Record<string, unknown>;
        const eventName = String(data.event || '');
        if (eventName === 'pong') {
          this.lastPongAt = Date.now();
        } else if (eventName === 'auth:ok') {
          this.connected = true;
          this.lastPongAt = Date.now();
          const uids = Array.isArray(data.onlineUids) ? (data.onlineUids as string[]) : [];
          this.onlineUids = new Set(uids);
          if (this.hasAuthenticatedOnce) {
            this.emitLocal('ws:reconnected', data);
          }
          this.hasAuthenticatedOnce = true;
        } else if (eventName === 'presence:update') {
          const uid = String(data.uid || '');
          if (uid) {
            if (data.isOnline) this.onlineUids.add(uid);
            else this.onlineUids.delete(uid);
          }
        }
        this.emitLocal(eventName, data);
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onerror = () => {
      this.connected = false;
    };

    ws.onclose = () => {
      this.connected = false;
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      this.emitLocal('ws:disconnected', {});
      if (this.shouldConnect && getSessionToken()) {
        const delay = Math.min(12000, 700 * Math.pow(1.5, this.reconnectAttempt++));
        this.reconnectTimer = window.setTimeout(() => void this.connect(), delay);
      }
    };
  }

  disconnect(): void {
    this.shouldConnect = false;
    this.connected = false;
    this.hasAuthenticatedOnce = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  send(payload: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  on(event: string, handler: WsEventHandler): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
    return () => {
      this.listeners.get(event)?.delete(handler);
    };
  }

  private emitLocal(event: string, payload: Record<string, unknown>): void {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    for (const fn of handlers) {
      try {
        fn(payload);
      } catch (err) {
        console.error('WS listener error:', err);
      }
    }
  }
}

export const wsClient = new MeetYouWsClient();
