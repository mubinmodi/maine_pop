// Which counties the whole state's map loads blocks and parcels for: those on screen.
import type { AreaInfo } from "./api";

type Box = [number, number, number, number];   // west, south, east, north

/** Counties whose box meets the view, nearest the view's centre first, at most `max`; with
 * none on screen (out at sea), the nearest one, so the map always has something to draw. */
export function countiesInView(counties: AreaInfo[], view: Box, max = 3): string[] {
  const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
  const dist = (b: Box) => ((b[0] + b[2]) / 2 - cx) ** 2 + ((b[1] + b[3]) / 2 - cy) ** 2;
  const withBox = counties.filter((c) => c.bbox) as (AreaInfo & { bbox: Box })[];
  const meets = withBox.filter(({ bbox: b }) => b[0] <= view[2] && b[2] >= view[0] && b[1] <= view[3] && b[3] >= view[1]);
  const pool = meets.length ? meets : withBox;
  return pool.sort((a, b) => dist(a.bbox) - dist(b.bbox)).slice(0, meets.length ? max : 1).map((c) => c.id);
}
