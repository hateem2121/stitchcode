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

  it("strips external http/https/protocol-relative SVG image hrefs and remote CSS @import/url()", () => {
    const malicious =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
      '<style>@import url("https://evil.example/a.css"); .x { fill: url(https://evil.example/b.png); }</style>' +
      '<image href="https://evil.example/pixel.png" width="10" height="10" />' +
      '<image xlink:href="//evil.example/proto.png" width="10" height="10" />' +
      '<rect width="10" height="10" fill="url(https://evil.example/leak#g)" filter="url(//evil.example/f#x)" />' +
      "</svg>";

    const sanitized = sanitizeSvg(malicious);

    expect(sanitized).not.toContain("evil.example");
    expect(sanitized).not.toContain("@import");
    expect(sanitized).toContain("<rect");
  });
});
