import { describe, it, expect } from "vitest";
import { sanitizeSvg } from "./sanitizeSvg";
import { createMatrix, renderSVG } from "./qr";
import { DEFAULT_STYLE, toRenderOptions } from "./style";

describe("sanitizeSvg", () => {
  it("returns an empty string for empty input without requiring App initialization", () => {
    expect(sanitizeSvg("")).toBe("");
  });

  it("preserves valid QR SVG markup intact", () => {
    const matrix = createMatrix("https://stitchcode.run", "M");
    const svg = renderSVG(matrix, toRenderOptions(DEFAULT_STYLE, null, 0), 256);

    const sanitized = sanitizeSvg(svg);

    expect(sanitized).toContain("<svg");
    expect(sanitized).toContain("viewBox=");
    expect(sanitized).toContain("<rect");
    expect(sanitized).toContain("</svg>");
  });

  it("preserves safe SVG filter elements", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<defs><filter id="soft"><feGaussianBlur stdDeviation="1" /></filter></defs>' +
      '<rect width="10" height="10" filter="url(#soft)" />' +
      "</svg>";

    const sanitized = sanitizeSvg(svg);

    expect(sanitized).toContain("<filter");
    expect(sanitized).toContain("feGaussianBlur");
    expect(sanitized).toContain("<rect");
  });

  it("strips script tags from SVG markup", () => {
    const malicious =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      "<script>alert('xss')</script>" +
      '<rect width="10" height="10" />' +
      "</svg>";

    const sanitized = sanitizeSvg(malicious);

    expect(sanitized).not.toContain("<script");
    expect(sanitized).not.toContain("alert(");
    expect(sanitized).toContain("<rect");
  });

  it("strips inline event handlers and javascript URLs from SVG markup", () => {
    const malicious =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">' +
      '<a href="javascript:alert(2)"><rect width="10" height="10" onclick="alert(3)" /></a>' +
      '<image href="x" onerror="alert(4)" />' +
      "</svg>";

    const sanitized = sanitizeSvg(malicious);

    expect(sanitized).not.toContain("onload");
    expect(sanitized).not.toContain("onclick");
    expect(sanitized).not.toContain("onerror");
    expect(sanitized).not.toContain("javascript:");
    expect(sanitized).toContain("<rect");
  });

  it("preserves embedded data:image/ logos and clipPath in Color badge SVGs", () => {
    const matrix = createMatrix("https://stitchcode.run", "H");
    const dataUri =
      "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2264%22%20height%3D%2264%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20fill%3D%22%23e1306c%22%2F%3E%3C%2Fsvg%3E";
    const svg = renderSVG(
      matrix,
      toRenderOptions(
        { ...DEFAULT_STYLE, ec: "H", logo: dataUri, logoMode: "badge", badgeShape: "circle" },
        null,
        7,
      ),
      256,
    );

    const sanitized = sanitizeSvg(svg);

    expect(sanitized).toContain("<clipPath");
    expect(sanitized).toContain("<image");
    expect(sanitized).toContain("data:image/svg+xml,");
  });

  it("rejects external http/https, protocol-relative, and javascript image references", () => {
    const malicious =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' +
      '<image href="https://evil.example/track.png" width="10" height="10" />' +
      '<image href="http://evil.example/track.png" width="10" height="10" />' +
      '<image href="//evil.example/track.png" width="10" height="10" />' +
      '<image href="javascript:alert(1)" width="10" height="10" />' +
      '<image href="data:text/html,<script>alert(1)</script>" width="10" height="10" />' +
      '<rect width="20" height="20" />' +
      "</svg>";

    const sanitized = sanitizeSvg(malicious);

    expect(sanitized).not.toContain("evil.example");
    expect(sanitized).not.toContain("javascript:");
    expect(sanitized).not.toContain("data:text/html");
    expect(sanitized).toContain("<rect");
  });
});
