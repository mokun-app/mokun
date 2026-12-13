/** JPEG fixture bytes for the image unit tests and the format corpus (no binaries committed). */

/** Minimal JPEG: SOI, APP1 Exif (IFD0 → Exif IFD → DateTimeOriginal), SOF0 300×150, SOS. */
export function jpegWithExif(taken: string): Buffer {
  const tiff = Buffer.alloc(8 + 18 + 18 + 20);
  tiff.write("II", 0, "ascii");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 at 8
  tiff.writeUInt16LE(1, 8); // one entry
  tiff.writeUInt16LE(0x8769, 10); // Exif IFD pointer
  tiff.writeUInt16LE(4, 12); // LONG
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18); // Exif IFD at 26
  tiff.writeUInt32LE(0, 22); // next IFD
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9003, 28); // DateTimeOriginal
  tiff.writeUInt16LE(2, 30); // ASCII
  tiff.writeUInt32LE(20, 32);
  tiff.writeUInt32LE(44, 36); // string at 44
  tiff.write(`${taken}\0`, 44, "ascii");
  const app1Body = Buffer.concat([Buffer.from("Exif\0\0", "ascii"), tiff]);
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1]),
    Buffer.from([(app1Body.length + 2) >> 8, (app1Body.length + 2) & 0xff]),
    app1Body
  ]);
  const sof = Buffer.from("ffc0001108009601" + "2c03012200021101031101", "hex");
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app1,
    sof,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9])
  ]);
}
