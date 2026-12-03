import { describe, expect, it } from "vitest";
import { procedureExtension } from "./procedure-file";

describe("procedure uploads", () => {
  it("identifies supported files from their signatures", () => {
    expect(procedureExtension(Buffer.from("%PDF-1.7"))).toBe(".pdf");
    expect(procedureExtension(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(".png");
    expect(procedureExtension(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe(".jpg");
  });
  it("rejects script-capable content and incomplete signatures", () => {
    for (const input of ["<html><script>alert(1)</script></html>", "<svg/>", "%PDF", ""]) {
      expect(() => procedureExtension(Buffer.from(input))).toThrow("PDF, PNG or JPEG");
    }
  });
});
