import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { RecentBuilds } from "./RecentBuilds";
import { DEFAULT_FORMS } from "../lib/payloads";
import { DEFAULT_STYLE } from "../lib/style";
import * as styleMod from "../lib/style";
import * as sanitizeMod from "../lib/sanitizeSvg";
import {
  clearThumbnailCache,
  peekCachedThumbnail,
  setCachedThumbnail,
  THUMB_CACHE_MAX,
} from "../lib/thumbCache";
import type { HistoryItem } from "../lib/history";

function makeHistory(count: number): HistoryItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `build-${i}`,
    ts: Date.now() - i * 60_000,
    type: "url",
    forms: { ...DEFAULT_FORMS, url: `https://example.com/build/${i}` },
    style: {
      ...DEFAULT_STYLE,
      bg: i % 3 === 0 ? "#f0eedf" : "#ffffff",
      transparentBg: i % 5 === 0,
    },
    payload: `https://example.com/build/${i}`,
    label: `Build ${i}`,
  }));
}

interface MockObserverRecord {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  observed: Set<Element>;
  disconnected: boolean;
  trigger: (elements: Element[], isIntersecting?: boolean) => void;
}

function installMockIntersectionObserver() {
  const records: MockObserverRecord[] = [];
  const originalIO = globalThis.IntersectionObserver;

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly scrollMargin = "0px";
    readonly thresholds: ReadonlyArray<number>;
    private readonly record: MockObserverRecord;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.root = options?.root ?? null;
      this.rootMargin = options?.rootMargin ?? "0px";
      const t = options?.threshold ?? 0;
      this.thresholds = Array.isArray(t) ? t : [t];
      this.record = {
        callback,
        options,
        observed: new Set(),
        disconnected: false,
        trigger: (elements, isIntersecting = true) => {
          const entries = elements.map(
            (target) =>
              ({
                target,
                isIntersecting,
                intersectionRatio: isIntersecting ? 1 : 0,
              }) as IntersectionObserverEntry,
          );
          callback(entries, this);
        },
      };
      records.push(this.record);
    }

    observe(target: Element) {
      this.record.observed.add(target);
    }

    unobserve(target: Element) {
      this.record.observed.delete(target);
    }

    disconnect() {
      this.record.disconnected = true;
      this.record.observed.clear();
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  return {
    records,
    restore: () => {
      vi.stubGlobal("IntersectionObserver", originalIO);
    },
  };
}

describe("RecentBuilds viewport-gated thumbnails", () => {
  const noop = vi.fn();

  beforeEach(() => {
    clearThumbnailCache();
    noop.mockReset();
  });

  afterEach(() => {
    clearThumbnailCache();
    vi.restoreAllMocks();
  });

  it("triggers zero renderStyledSVG and zero sanitizeSvg calls for 30 off-screen builds while preserving accessible buttons and fixed-size placeholders", () => {
    const io = installMockIntersectionObserver();
    try {
      const renderSpy = vi.spyOn(styleMod, "renderStyledSVG");
      const sanitizeSpy = vi.spyOn(sanitizeMod, "sanitizeSvg");
      const items = makeHistory(30);

      const { container } = render(
        <RecentBuilds
          history={items}
          onRestore={noop}
          onTogglePin={noop}
          onRename={noop}
          onRemove={noop}
          onClearAll={noop}
        />,
      );

      // Off-screen: zero SVG generation and zero sanitization
      expect(renderSpy).not.toHaveBeenCalled();
      expect(sanitizeSpy).not.toHaveBeenCalled();

      // Every card still renders its accessible restore button and fixed-size placeholder
      expect(screen.getAllByRole("button", { name: /^Restore Build / })).toHaveLength(30);
      const placeholders = container.querySelectorAll('[data-thumb-placeholder="true"]');
      expect(placeholders).toHaveLength(30);
      expect(container.querySelectorAll(".qr-live")).toHaveLength(0);

      // Strip-level vertical observer (root: null) is active with a preload margin
      const stripObserver = io.records.find(
        (r) => (r.options?.root ?? null) === null && (r.options?.rootMargin ?? "").includes("200px"),
      );
      expect(stripObserver).toBeDefined();
      expect(stripObserver!.observed.size).toBe(1);
    } finally {
      io.restore();
    }
  });

  it("renders only horizontally intersecting cards once the strip enters the viewport, and caches sanitized SVGs across reorder/remount", async () => {
    const io = installMockIntersectionObserver();
    try {
      const renderSpy = vi
        .spyOn(styleMod, "renderStyledSVG")
        .mockImplementation(async (payload) => `<svg data-payload="${payload}"></svg>`);
      const sanitizeSpy = vi.spyOn(sanitizeMod, "sanitizeSvg");
      const items = makeHistory(30);

      const { container, rerender, unmount } = render(
        <RecentBuilds
          history={items}
          onRestore={noop}
          onTogglePin={noop}
          onRename={noop}
          onRemove={noop}
          onClearAll={noop}
        />,
      );

      // 1. Trigger vertical visibility of the RecentBuilds strip
      const stripObserver = io.records.find(
        (r) => (r.options?.root ?? null) === null && (r.options?.rootMargin ?? "").includes("200px"),
      );
      expect(stripObserver).toBeDefined();
      const [stripEl] = Array.from(stripObserver!.observed);

      act(() => {
        stripObserver!.trigger([stripEl], true);
      });

      // Horizontal observer (root: stripEl) is now attached to all 30 thumb wrappers
      const cardObserver = io.records.find((r) => r.options?.root === stripEl);
      expect(cardObserver).toBeDefined();
      expect(cardObserver!.observed.size).toBe(30);
      expect(renderSpy).not.toHaveBeenCalled();

      // 2. Intersect only the first 5 cards horizontally
      const firstFive = Array.from(cardObserver!.observed).slice(0, 5);
      act(() => {
        cardObserver!.trigger(firstFive, true);
      });

      await waitFor(() => {
        expect(container.querySelectorAll(".qr-live")).toHaveLength(5);
      });

      expect(renderSpy).toHaveBeenCalledTimes(5);
      expect(sanitizeSpy).toHaveBeenCalledTimes(5);
      expect(container.querySelectorAll('[data-thumb-placeholder="true"]')).toHaveLength(25);

      // 3. Pinning / reordering card #2 to the front must reuse cached sanitized thumbnails
      const reordered = [
        { ...items[2], pinned: true },
        items[0],
        items[1],
        ...items.slice(3),
      ];
      rerender(
        <RecentBuilds
          history={reordered}
          onRestore={noop}
          onTogglePin={noop}
          onRename={noop}
          onRemove={noop}
          onClearAll={noop}
        />,
      );

      expect(renderSpy).toHaveBeenCalledTimes(5);
      expect(sanitizeSpy).toHaveBeenCalledTimes(5);
      expect(container.querySelectorAll(".qr-live")).toHaveLength(5);

      // 4. Unmounting and remounting still reuses the 5 cached thumbnails without re-rendering
      unmount();
      const remounted = render(
        <RecentBuilds
          history={reordered}
          onRestore={noop}
          onTogglePin={noop}
          onRename={noop}
          onRemove={noop}
          onClearAll={noop}
        />,
      );
      expect(renderSpy).toHaveBeenCalledTimes(5);
      expect(sanitizeSpy).toHaveBeenCalledTimes(5);
      expect(remounted.container.querySelectorAll(".qr-live")).toHaveLength(5);
    } finally {
      io.restore();
    }
  });

  it("falls back to immediate rendering when IntersectionObserver is unavailable", async () => {
    const originalIO = globalThis.IntersectionObserver;
    vi.stubGlobal("IntersectionObserver", undefined);
    try {
      const renderSpy = vi
        .spyOn(styleMod, "renderStyledSVG")
        .mockImplementation(async (payload) => `<svg data-payload="${payload}"></svg>`);
      const items = makeHistory(4);

      const { container } = render(
        <RecentBuilds
          history={items}
          onRestore={noop}
          onTogglePin={noop}
          onRename={noop}
          onRemove={noop}
          onClearAll={noop}
        />,
      );

      await waitFor(() => {
        expect(container.querySelectorAll(".qr-live")).toHaveLength(4);
      });
      expect(renderSpy).toHaveBeenCalledTimes(4);
    } finally {
      vi.stubGlobal("IntersectionObserver", originalIO);
    }
  });

  it("bounds the sanitized thumbnail LRU cache to THUMB_CACHE_MAX entries", () => {
    for (let i = 0; i < THUMB_CACHE_MAX + 5; i++) {
      setCachedThumbnail(`sig-${i}`, `<svg>${i}</svg>`);
    }
    expect(peekCachedThumbnail("sig-0")).toBeUndefined();
    expect(peekCachedThumbnail("sig-4")).toBeUndefined();
    expect(peekCachedThumbnail("sig-5")).toBe("<svg>5</svg>");
    expect(peekCachedThumbnail(`sig-${THUMB_CACHE_MAX + 4}`)).toBe(
      `<svg>${THUMB_CACHE_MAX + 4}</svg>`,
    );
  });
});
