import { describe, it, expect, vi, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useLogoGrid, type LogoGridParams, type LogoGridState } from "./useLogoGrid";
import { createMatrix, logoToGrid } from "./qr";

/* jsdom cannot decode images, so the rasteriser is mocked with a synthetic
   grid — these tests verify WHICH inputs trigger re-rasterisation (the old
   params cache skipped runs when only the logo image or matrix changed). */
vi.mock("./qr", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./qr")>();
  return {
    ...orig,
    logoToGrid: vi.fn(async (_logo: string, n: number) => {
      const grid = new Uint8Array(n * n);
      grid.fill(1, 0, Math.floor(n * n) / 2);
      return grid;
    }),
  };
});

describe("useLogoGrid.ts", () => {
  const defaultParams: LogoGridParams = {
    scale: 0.3,
    threshold: 0.5,
    edge: "crisp",
    bg: "#ffffff",
    mode: "inlay",
    ec: "H",
    brightness: 1,
    contrast: 1,
    fade: 0,
  };

  it("should return idle state when logo or matrix is null", () => {
    const { result } = renderHook(() => useLogoGrid(null, null, defaultParams));
    expect(result.current.grid).toBeNull();
    expect(result.current.n).toBe(0);
    expect(result.current.warning).toBeNull();
  });

  it("should return warning on invalid logo format", async () => {
    const matrix = createMatrix("https://example.com", "M");
    const { result } = renderHook(() =>
      useLogoGrid("invalid-protocol://logo.png", matrix, defaultParams),
    );

    await waitFor(() => {
      expect(result.current.warning).toContain("Invalid logo format");
    });
  });

  it("re-rasterises when a DIFFERENT logo arrives with identical params (stale-cache regression)", async () => {
    const matrix = createMatrix("https://example.com", "H");
    const logoA = "data:image/png;base64,AAAA";
    const logoB = "data:image/png;base64,BBBB";

    const { result, rerender } = renderHook<LogoGridState, { logo: string | null }>(
      ({ logo }) => useLogoGrid(logo, matrix, defaultParams),
      { initialProps: { logo: logoA } },
    );
    await waitFor(() => expect(result.current.grid).not.toBeNull());
    expect(result.current.n).toBeGreaterThan(0);

    // remove → idle …
    rerender({ logo: null });
    expect(result.current.grid).toBeNull();

    // … then a different logo with the same params must rasterise again
    rerender({ logo: logoB });
    await waitFor(() => expect(result.current.grid).not.toBeNull());
  });

  it("re-sizes the grid when the payload grows the code (stale-cache regression)", async () => {
    const logo = "data:image/png;base64,AAAA";
    const small = createMatrix("https://example.com", "Q");
    const { result, rerender } = renderHook(
      ({ matrix }: { matrix: typeof small }) => useLogoGrid(logo, matrix, defaultParams),
      { initialProps: { matrix: small } },
    );
    await waitFor(() => expect(result.current.grid).not.toBeNull());
    const n1 = result.current.n;

    // a much longer payload → higher version → larger matrix
    const big = createMatrix(`https://example.com/${"catalogue/".repeat(12)}`, "Q");
    rerender({ matrix: big });
    await waitFor(() => expect(result.current.n).toBeGreaterThan(n1));
    // grid re-rasterised at the new geometry
    expect(result.current.grid?.length).toBe(result.current.n * result.current.n);
  });

  it("exposes per-block inlaySafety and reports clamped when inlay scale exceeds RS budget", async () => {
    const logo = "data:image/png;base64,AAAA";
    const matrix = createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
    const { result } = renderHook(() =>
      useLogoGrid(logo, matrix, { ...defaultParams, mode: "inlay", ec: "H", scale: 0.9 }),
    );
    await waitFor(() => expect(result.current.grid).not.toBeNull());
    expect(result.current.inlaySafety).not.toBeNull();
    expect(result.current.inlaySafety?.ok).toBe(true);
    expect(result.current.inlaySafety?.worstBlockPct).toBeLessThan(70);
    expect(result.current.clamped).toBe(true);
  });

  it("forwards transparentBg to rasterizeLogoGrid and re-rasterises when it toggles with unchanged bg", async () => {
    const mockedLogoToGrid = vi.mocked(logoToGrid);
    mockedLogoToGrid.mockClear();

    const logo = "data:image/png;base64,TRANSPARENT";
    const matrix = createMatrix("https://example.com", "H");

    const { result, rerender } = renderHook<LogoGridState, { transparentBg: boolean }>(
      ({ transparentBg }) =>
        useLogoGrid(logo, matrix, { ...defaultParams, bg: "#f5f5f0", transparentBg }),
      { initialProps: { transparentBg: false } },
    );

    await waitFor(() => expect(result.current.grid).not.toBeNull());
    expect(mockedLogoToGrid).toHaveBeenCalledTimes(1);
    expect(mockedLogoToGrid).toHaveBeenLastCalledWith(
      logo,
      expect.any(Number),
      defaultParams.threshold,
      "#f5f5f0",
      defaultParams.edge,
      expect.objectContaining({
        res: 1,
        brightness: defaultParams.brightness,
        contrast: defaultParams.contrast,
        fade: defaultParams.fade,
      }),
    );

    rerender({ transparentBg: true });
    await waitFor(() => expect(mockedLogoToGrid).toHaveBeenCalledTimes(2));
    expect(mockedLogoToGrid).toHaveBeenLastCalledWith(
      logo,
      expect.any(Number),
      defaultParams.threshold,
      "transparent",
      defaultParams.edge,
      expect.objectContaining({
        res: 1,
        brightness: defaultParams.brightness,
        contrast: defaultParams.contrast,
        fade: defaultParams.fade,
      }),
    );

    rerender({ transparentBg: false });
    await waitFor(() => expect(mockedLogoToGrid).toHaveBeenCalledTimes(3));
    expect(mockedLogoToGrid).toHaveBeenLastCalledWith(
      logo,
      expect.any(Number),
      defaultParams.threshold,
      "#f5f5f0",
      defaultParams.edge,
      expect.objectContaining({
        res: 1,
        brightness: defaultParams.brightness,
        contrast: defaultParams.contrast,
        fade: defaultParams.fade,
      }),
    );
  });

  describe("frame coalescing and stale-result guarding", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it("coalesces 60 rapid slider updates into a single logoToGrid call by cancelling superseded animation frames", async () => {
      const mockedLogoToGrid = vi.mocked(logoToGrid);
      mockedLogoToGrid.mockClear();

      let nextRafId = 1;
      const callbacks = new Map<number, FrameRequestCallback>();
      const rafSpy = vi
        .spyOn(globalThis, "requestAnimationFrame")
        .mockImplementation((cb: FrameRequestCallback) => {
          const id = nextRafId++;
          callbacks.set(id, cb);
          return id;
        });
      const cafSpy = vi
        .spyOn(globalThis, "cancelAnimationFrame")
        .mockImplementation((id: number) => {
          callbacks.delete(id);
        });

      const matrix = createMatrix("https://example.com", "H");
      const logo = "data:image/png;base64,AAAA";

      const { result, rerender } = renderHook<LogoGridState, { params: LogoGridParams }>(
        ({ params }) => useLogoGrid(logo, matrix, params),
        { initialProps: { params: defaultParams } },
      );

      // 60 rapid slider updates before the next animation frame fires
      for (let i = 1; i <= 60; i++) {
        rerender({
          params: {
            ...defaultParams,
            threshold: 0.2 + (i / 60) * 0.6,
            brightness: 0.6 + (i / 60) * 0.8,
          },
        });
      }

      // 61 total frames scheduled (initial + 60 updates); 60 superseded frames cancelled
      expect(rafSpy).toHaveBeenCalledTimes(61);
      expect(cafSpy).toHaveBeenCalledTimes(60);
      expect(callbacks.size).toBe(1);
      expect(mockedLogoToGrid).toHaveBeenCalledTimes(0);

      // Flush the single surviving animation frame
      await act(async () => {
        for (const cb of [...callbacks.values()]) cb(16);
      });

      await waitFor(() => expect(result.current.grid).not.toBeNull());
      expect(mockedLogoToGrid).toHaveBeenCalledTimes(1);
      expect(mockedLogoToGrid).toHaveBeenLastCalledWith(
        logo,
        expect.any(Number),
        0.8,
        defaultParams.bg,
        defaultParams.edge,
        expect.objectContaining({ brightness: 1.4 }),
      );
    });

    it("falls back to a 16ms timer when requestAnimationFrame is unavailable", async () => {
      vi.useFakeTimers();
      const mockedLogoToGrid = vi.mocked(logoToGrid);
      mockedLogoToGrid.mockClear();

      const origRaf = globalThis.requestAnimationFrame;
      const origCaf = globalThis.cancelAnimationFrame;
      vi.stubGlobal("requestAnimationFrame", undefined);
      vi.stubGlobal("cancelAnimationFrame", undefined);

      try {
        const matrix = createMatrix("https://example.com", "H");
        const logo = "data:image/png;base64,TIMER";
        const { result, rerender } = renderHook<LogoGridState, { threshold: number }>(
          ({ threshold }) => useLogoGrid(logo, matrix, { ...defaultParams, threshold }),
          { initialProps: { threshold: 0.4 } },
        );

        rerender({ threshold: 0.6 });
        rerender({ threshold: 0.75 });
        expect(mockedLogoToGrid).toHaveBeenCalledTimes(0);

        await act(async () => {
          vi.advanceTimersByTime(16);
          await Promise.resolve();
        });

        expect(mockedLogoToGrid).toHaveBeenCalledTimes(1);
        expect(result.current.grid).not.toBeNull();
      } finally {
        vi.stubGlobal("requestAnimationFrame", origRaf);
        vi.stubGlobal("cancelAnimationFrame", origCaf);
      }
    });

    it("discards a late-resolving async logoToGrid call when superseded by a newer update", async () => {
      const mockedLogoToGrid = vi.mocked(logoToGrid);
      mockedLogoToGrid.mockClear();

      const resolvers: Array<(grid: Uint8Array) => void> = [];
      mockedLogoToGrid.mockImplementation(
        () =>
          new Promise<Uint8Array>((resolve) => {
            resolvers.push(resolve);
          }),
      );

      let nextRafId = 1;
      const callbacks = new Map<number, FrameRequestCallback>();
      vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
        const id = nextRafId++;
        callbacks.set(id, cb);
        return id;
      });
      vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
        callbacks.delete(id);
      });

      const matrix = createMatrix("https://example.com", "H");
      const logo = "data:image/png;base64,RACE";
      const { result, rerender } = renderHook<LogoGridState, { threshold: number }>(
        ({ threshold }) => useLogoGrid(logo, matrix, { ...defaultParams, threshold }),
        { initialProps: { threshold: 0.3 } },
      );

      // Fire frame 1 so request 1 is in flight
      act(() => {
        for (const [id, cb] of [...callbacks.entries()]) {
          callbacks.delete(id);
          cb(16);
        }
      });
      expect(resolvers).toHaveLength(1);

      // Trigger a newer update and fire frame 2
      rerender({ threshold: 0.7 });
      act(() => {
        for (const [id, cb] of [...callbacks.entries()]) {
          callbacks.delete(id);
          cb(32);
        }
      });
      expect(resolvers).toHaveLength(2);

      const grid1 = new Uint8Array(25).fill(1);
      const grid2 = new Uint8Array(25).fill(0);
      grid2[0] = 1;
      grid2[1] = 1;

      // Resolve request 2 first, then request 1 late
      await act(async () => {
        resolvers[1](grid2);
        await Promise.resolve();
      });
      expect(result.current.grid).toBe(grid2);

      await act(async () => {
        resolvers[0](grid1);
        await Promise.resolve();
      });
      // Request 1 must be discarded
      expect(result.current.grid).toBe(grid2);
    });
  });
});
