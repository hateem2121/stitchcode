import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PrintVerifierModal } from "./PrintVerifierModal";
import * as decodeLib from "../lib/decode";

vi.mock("../lib/decode", () => ({
  decodeQR: vi.fn(),
}));

describe("PrintVerifierModal", () => {
  const origImage = globalThis.Image;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createObjectURLSpy = vi.fn().mockReturnValue("blob:print-proof-1");
    revokeObjectURLSpy = vi.fn();
    URL.createObjectURL = createObjectURLSpy as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURLSpy as unknown as typeof URL.revokeObjectURL;

    class MockImage {
      naturalWidth = 600;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue({
        data: new Uint8ClampedArray(4),
        width: 1,
        height: 1,
      }),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    globalThis.Image = origImage;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("verifies a matching printed QR photo and renders parsed GS1 attributes", async () => {
    const gs1Payload = "https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001?17=271231";
    vi.mocked(decodeLib.decodeQR).mockResolvedValueOnce(gs1Payload);

    render(
      <PrintVerifierModal
        open={true}
        onOpenChange={vi.fn()}
        expectedPayload={gs1Payload}
      />,
    );

    const input = screen.getByLabelText(/Upload or capture printed QR photo/i);
    const file = new File([new Uint8Array([1, 2, 3])], "tag.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Verified — printed QR matches/i)).toBeInTheDocument();
    });
    expect(screen.getByText("09506000134352")).toBeInTheDocument();
    expect(screen.getByText("AW26")).toBeInTheDocument();
    expect(screen.getByText("LOT42")).toBeInTheDocument();
    expect(screen.getByText("SN0001")).toBeInTheDocument();
    expect(screen.getByText("271231")).toBeInTheDocument();
  });

  it("reports payload mismatch and unreadable photo states honestly", async () => {
    vi.mocked(decodeLib.decodeQR).mockResolvedValueOnce("https://different.example");

    render(
      <PrintVerifierModal
        open={true}
        onOpenChange={vi.fn()}
        expectedPayload="https://expected.example"
      />,
    );

    const input = screen.getByLabelText(/Upload or capture printed QR photo/i);
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "mismatch.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => {
      expect(screen.getByText(/payload differs from your active code/i)).toBeInTheDocument();
    });

    vi.mocked(decodeLib.decodeQR).mockResolvedValueOnce(null);
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([2])], "blurry.webp", { type: "image/webp" })] },
    });

    await waitFor(() => {
      expect(screen.getByText(/No readable QR found/i)).toBeInTheDocument();
    });
  });

  it("rejects non-image files and files larger than 20 MB, but accepts blank-MIME .png files", async () => {
    vi.mocked(decodeLib.decodeQR).mockResolvedValueOnce("https://ok.example");

    render(
      <PrintVerifierModal
        open={true}
        onOpenChange={vi.fn()}
        expectedPayload="https://ok.example"
      />,
    );

    const input = screen.getByLabelText(/Upload or capture printed QR photo/i);

    // Non-image file rejected
    fireEvent.change(input, {
      target: { files: [new File(["hello"], "notes.txt", { type: "text/plain" })] },
    });
    expect(screen.getByText(/Choose a photo \(PNG, JPG, WebP\)/i)).toBeInTheDocument();

    // Oversized (>20 MB) file rejected
    const huge = new File([new Uint8Array(1)], "huge.png", { type: "image/png" });
    Object.defineProperty(huge, "size", { value: 21 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [huge] } });
    expect(screen.getByText(/keep it under 20 MB/i)).toBeInTheDocument();

    // Blank MIME with valid .png extension accepted (common on some mobile browsers)
    const blankMime = new File([new Uint8Array([1, 2, 3])], "camera.png", { type: "" });
    fireEvent.change(input, { target: { files: [blankMime] } });
    await waitFor(() => {
      expect(screen.getByText(/Verified — printed QR matches/i)).toBeInTheDocument();
    });
  });

  it("revokes object URLs when modal closes and unmounts so uploaded photos do not leak memory", async () => {
    vi.mocked(decodeLib.decodeQR).mockResolvedValueOnce("https://ok.example");

    const { rerender, unmount } = render(
      <PrintVerifierModal
        open={true}
        onOpenChange={vi.fn()}
        expectedPayload="https://ok.example"
      />,
    );

    const input = screen.getByLabelText(/Upload or capture printed QR photo/i);
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "shot.png", { type: "image/png" })] },
    });

    await waitFor(() => {
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    });

    rerender(
      <PrintVerifierModal
        open={false}
        onOpenChange={vi.fn()}
        expectedPayload="https://ok.example"
      />,
    );

    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:print-proof-1");
    unmount();
  });
});
