"use client";

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const closingChannels = new Map<string, Promise<unknown>>();
let client: SupabaseClient | undefined;

export function useRoomRealtime({ roomId, enabled, onMatchFound, onRoomUpdated }: {
  roomId?: string;
  enabled: boolean;
  onMatchFound: () => void;
  onRoomUpdated: () => void;
}): { connected: boolean } {
  const [connectedRoomId, setConnectedRoomId] = useState<string>();
  const onMatchFoundRef = useRef(onMatchFound);
  const onRoomUpdatedRef = useRef(onRoomUpdated);

  useEffect(() => {
    onMatchFoundRef.current = onMatchFound;
    onRoomUpdatedRef.current = onRoomUpdated;
  }, [onMatchFound, onRoomUpdated]);

  useEffect(() => {
    setConnectedRoomId(undefined);
    if (!enabled || !roomId || !UUID.test(roomId) || !url || !anonKey) return;

    const topic = `bizcebu:${roomId}`;
    let channel: RealtimeChannel | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let needsResync = false;

    function scheduleCoalescedUpdate() {
      if (disposed || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!disposed) onRoomUpdatedRef.current();
      }, 150);
    }

    function removeChannel() {
      if (!client || !channel) return;
      const removal = client.removeChannel(channel).catch(() => {});
      channel = undefined;
      closingChannels.set(topic, removal);
      void removal.then(() => {
        if (closingChannels.get(topic) === removal) closingChannels.delete(topic);
      });
    }

    async function subscribe(supabaseUrl: string, key: string) {
      try {
        // Supabase reuses a channel by topic until its async removal finishes.
        await closingChannels.get(topic);
        if (disposed) return;

        client ??= createClient(supabaseUrl, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        channel = client.channel(topic, { config: { private: false } });
        channel
          .on("broadcast", { event: "match:found" }, () => {
            if (!disposed) onMatchFoundRef.current();
          })
          .on("broadcast", { event: "swipe:progress" }, scheduleCoalescedUpdate)
          .on("broadcast", { event: "deck:reordered" }, () => {
            if (!disposed) onRoomUpdatedRef.current();
          })
          .subscribe((status) => {
            if (disposed) return;
            if (status === "SUBSCRIBED") {
              setConnectedRoomId(roomId);
              if (needsResync) {
                needsResync = false;
                onRoomUpdatedRef.current();
              }
            } else {
              needsResync = true;
              setConnectedRoomId(undefined);
            }
          });
      } catch {
        if (!disposed) setConnectedRoomId(undefined);
        removeChannel();
      }
    }

    void subscribe(url, anonKey);

    return () => {
      disposed = true;
      clearTimeout(timer);
      removeChannel();
    };
  }, [enabled, roomId]);

  return { connected: Boolean(enabled && roomId && connectedRoomId === roomId) };
}
