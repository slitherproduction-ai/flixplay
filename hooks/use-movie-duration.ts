import { useEffect, useRef, useState } from "react";
import { InteractionManager } from "react-native";
import type { ServerProfile, VodMovie } from "@/store/types";
import { getVodInfo } from "@/services/xtream";
import { durationMinutes, vodDuration } from "@/features/details/duration";

/** Load only the opened movie; never fetch details for the entire catalog. */
export function useMovieDuration(movie: VodMovie | undefined, profile: ServerProfile | undefined): string {
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const streamId = movie?.streamId;
  const key = JSON.stringify([profile?.id, movie?.id, streamId]);
  const known = durationMinutes(movie?.duration);
  const [loaded, setLoaded] = useState<{ key: string; duration: string } | null>(null);
  useEffect(() => {
    const server = profileRef.current;
    if (known || !server || !streamId) return;
    let active = true;
    const controller = new AbortController();
    const task = InteractionManager.runAfterInteractions(() => {
      void getVodInfo(server, streamId, controller.signal).then(raw => {
        const duration = vodDuration(raw);
        if (active && duration) setLoaded({ key, duration });
      }).catch(() => { /* Optional metadata must not block playback. */ });
    });
    return () => { active = false; task.cancel(); controller.abort(); };
  }, [key, known, streamId]);
  return known > 0 ? `${known} min` : loaded?.key === key ? loaded.duration : "";
}
