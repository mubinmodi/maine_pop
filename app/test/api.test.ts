import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearLayerCache, getAreas, getLayer, saveDatapoint, type RiskModel } from "../src/api";

const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

describe("getLayer", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    clearLayerCache();
    fetchMock = vi.fn(() => ok({ values: {} }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends one request for the same values, even while the first is in flight", async () => {
    const [a, b] = await Promise.all([
      getLayer("parcel", "population", "total", "estimate", []),
      getLayer("parcel", "population", "total", "estimate", []),
    ]);
    await getLayer("parcel", "population", "total", "estimate", []);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it("asks again for other values, other filters, or after a failure", async () => {
    await getLayer("parcel", "population", "total", "estimate", []);
    await getLayer("parcel", "population", "total", "share", []);
    await getLayer("parcel", "population", "total", "estimate", [{ variable: "age", category: "65+", op: ">", value: 1, measure: "estimate" }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response("down", { status: 500 })));
    await expect(getLayer("block", "population", "total", "estimate", [])).rejects.toThrow("500");
    await getLayer("block", "population", "total", "estimate", []);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("forgets every value once a data point is saved", async () => {
    await getLayer("parcel", "population", "total", "estimate", []);
    await saveDatapoint({ id: "x" } as RiskModel);
    await getLayer("parcel", "population", "total", "estimate", []);
    expect(fetchMock).toHaveBeenCalledTimes(3);          // layer, save, layer again
  });
});

describe("getAreas", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists the server's areas, or says there are none on a one-area server", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok([{ id: "york" }])));
    expect(await getAreas()).toEqual([{ id: "york" }]);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("", { status: 404 }))));
    expect(await getAreas()).toBeNull();
  });
});
