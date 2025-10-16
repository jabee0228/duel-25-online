import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { PresenceMeta } from './types';

export interface RealtimeHandlers {
  onSubscribed?: () => void;
  onPresenceSync?: (list: PresenceMeta[]) => void;
  onBroadcast?: (event: string, payload: any) => void;
}

export interface RoomConnection {
  supabase: SupabaseClient;
  channel: RealtimeChannel;
  self: PresenceMeta;
  send: (event: string, payload: any) => void;
  disconnect: () => Promise<void>;
}

export function createSupabase(): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  if (!url || !key) {
    console.warn('Missing Supabase credentials. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 20 } }
  });
}

export function joinRoom(supabase: SupabaseClient, roomId: string, me: PresenceMeta, handlers: RealtimeHandlers = {}): RoomConnection {
  const channel = supabase.channel(`room:${roomId}`, {
    config: { broadcast: { self: false }, presence: { key: me.userId } }
  });

  channel.on('presence', { event: 'sync' }, () => {
    const state = channel.presenceState<PresenceMeta>();
    const list: PresenceMeta[] = Object.values(state).flat().map((m: any) => m as PresenceMeta);
    handlers.onPresenceSync?.(list);
  });

  channel.on('broadcast', { event: 'app' }, ({ payload }) => {
    handlers.onBroadcast?.(payload.type, payload.data);
  });

  channel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await channel.track(me);
      handlers.onSubscribed?.();
    }
  });

  function send(event: string, data: any) {
    channel.send({ type: 'broadcast', event: 'app', payload: { type: event, data } });
  }

  async function disconnect() {
    try { await channel.untrack(); } catch {}
    try { await supabase.removeChannel(channel); } catch {}
  }

  return { supabase, channel, self: me, send, disconnect };
}

