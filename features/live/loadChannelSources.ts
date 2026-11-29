import { channelGroupKey } from "./channelGroups";
import type { ChannelItem } from "@/store/types";

/** Scan local pages without retaining a whole category in JS memory. */
export async function loadChannelSources(
  channel: Pick<ChannelItem, "name" | "categoryId">,
  readPage: (offset: number, limit: number) => Promise<ChannelItem[]>,
  cancelled: () => boolean = () => false,
): Promise<ChannelItem[]> {
  const key = channelGroupKey(channel.name);
  if (!key) return [];
  const matches = new Map<string, ChannelItem>();
  const size = 300;
  for (let offset = 0; !cancelled(); offset += size) {
    const page = await readPage(offset, size);
    if (cancelled()) return [];
    for (const item of page) {
      if (item.categoryId === channel.categoryId && channelGroupKey(item.name) === key) matches.set(item.id, item);
    }
    if (page.length < size) break;
  }
  return [...matches.values()];
}
