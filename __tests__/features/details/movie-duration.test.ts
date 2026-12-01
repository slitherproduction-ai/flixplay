import { act, renderHook, waitFor } from "@testing-library/react-native";
import { InteractionManager } from "react-native";
import { useMovieDuration } from "@/hooks/use-movie-duration";
import { getVodInfo } from "@/services/xtream";
import type { ServerProfile, VodMovie } from "@/store/types";

jest.mock("@/services/xtream", () => ({ getVodInfo: jest.fn() }));
const movie = { id: "movie-1", streamId: "1", duration: "N/A" } as VodMovie;
const profile = { id: "server-1" } as ServerProfile;
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(InteractionManager, "runAfterInteractions").mockImplementation(callback => {
    if (typeof callback === "function") callback();
    return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() } as never;
  });
});
afterEach(() => jest.restoreAllMocks());

it("loads missing duration once and shares it with the detail screen", async () => {
  jest.mocked(getVodInfo).mockResolvedValue({ info: { duration_secs: 7200 } });
  const { result, rerender } = renderHook<string, { item: VodMovie }>(({ item }) => useMovieDuration(item, profile), { initialProps: { item: movie } });
  await waitFor(() => expect(result.current).toBe("120 min"));
  rerender({ item: { ...movie } });
  expect(getVodInfo).toHaveBeenCalledTimes(1);
});
it("does not overwrite the next movie with a late response", async () => {
  let resolve!: (value: unknown) => void;
  jest.mocked(getVodInfo).mockReturnValue(new Promise(done => { resolve = done; }));
  const { result, rerender } = renderHook<string, { item: VodMovie }>(({ item }) => useMovieDuration(item, profile), { initialProps: { item: movie } });
  rerender({ item: { ...movie, id: "movie-2", streamId: "2", duration: "90 min" } });
  await act(async () => { resolve({ info: { duration_secs: 7200 } }); });
  expect(result.current).toBe("90 min");
  expect(getVodInfo).toHaveBeenCalledTimes(1);
});
it("leaves playback available when metadata fails", async () => {
  jest.mocked(getVodInfo).mockRejectedValue(new Error("network"));
  const { result } = renderHook(() => useMovieDuration(movie, profile));
  await act(async () => {});
  expect(result.current).toBe("");
});
