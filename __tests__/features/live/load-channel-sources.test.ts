import { loadChannelSources } from "@/features/live/loadChannelSources";
import { channelSources } from "@/features/live/channelGroups";
import type { ChannelItem } from "@/store/types";
const ch = (id: string, name: string, categoryId = "1") => ({ id, name, categoryId } as ChannelItem);

it("recupera FHD, HD e SD em páginas diferentes do catálogo local", async () => {
  const first = ch("fhd", "Globo SP FHD");
  const rows = [first, ...Array.from({ length: 299 }, (_, i) => ch(String(i), `Outro ${i}`)), ch("hd", "Globo SP HD"), ch("sd", "Globo SP SD"), ch("rj", "Globo RJ HD"), ch("other", "Globo SP HD", "2")];
  const read = jest.fn(async (offset, limit) => rows.slice(offset, offset + limit));
  const result = await loadChannelSources(first, read);
  expect(read).toHaveBeenCalledTimes(2);
  expect(channelSources(first, result).map(x => x.label)).toEqual(["FHD", "HD", "SD"]);
});

it("descarta uma consulta ao sair ou trocar de servidor", async () => {
  let cancelled = false;
  const result = await loadChannelSources(ch("1", "Band HD"), async () => {
    cancelled = true;
    return [ch("2", "Band SD")];
  }, () => cancelled);
  expect(result).toEqual([]);
});
