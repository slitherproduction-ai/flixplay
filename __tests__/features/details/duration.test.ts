import { durationMinutes, vodDuration } from "@/features/details/duration";

describe("movie duration", () => {
  test.each([["01:45:00", 105], ["105 min", 105], ["1h 45min", 105], ["105", 105], ["N/A", 0], ["00:00:00", 0]])("parses %s", (input, expected) => {
    expect(durationMinutes(input)).toBe(expected);
  });
  it("uses seconds, clock format, and movie_data fallback", () => {
    expect(vodDuration({ info: { duration_secs: "6300", duration: "N/A" } })).toBe("105 min");
    expect(vodDuration({ info: { duration: "02:10:00" } })).toBe("130 min");
    expect(vodDuration({ info: {}, movie_data: { duration: "90 min" } })).toBe("90 min");
    expect(vodDuration({ info: { duration_secs: 0, duration: "N/A" } })).toBeNull();
    expect(vodDuration(null)).toBeNull();
  });
});
