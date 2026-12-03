// Keep uploaded procedures limited to passive file types. Never trust MIME or filename alone.
export function procedureExtension(bytes: Uint8Array): ".pdf" | ".png" | ".jpg" {
  const startsWith = (signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return ".pdf";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ".png";
  if (startsWith([0xff, 0xd8, 0xff])) return ".jpg";
  throw new Error("Procedure files must be PDF, PNG or JPEG.");
}
