// The desktop app's Windows icon: every frame of icon.ico is 32-bit with an alpha channel (the transparent logo, #1168),
// and the installer refreshes Explorer's icon cache so an update doesn't keep showing the old black-square logo.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ICONS = "../apps/desktop/src-tauri";

describe("desktop app icon", () => {
  it("icon.ico has 16-256 px frames, each 32-bit RGBA with transparent corners", () => {
    const b = readFileSync(`${ICONS}/icons/icon.ico`);
    const count = b.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const e = 6 + 16 * i;
      sizes.push(b[e] || 256);
      expect(b.readUInt16LE(e + 6)).toBe(32); // bits per pixel
      const frame = b.subarray(b.readUInt32LE(e + 12), b.readUInt32LE(e + 12) + b.readUInt32LE(e + 8));
      if (frame.readUInt32BE(0) === 0x89504e47) {
        expect(frame[25]).toBe(6); // PNG colour type 6: RGBA
      } else {
        expect(frame.readUInt16LE(14)).toBe(32); // BMP frame: 32-bit (BGRA), never 24-bit with only a mask
        expect(frame[frame.readUInt32LE(0) + 3]).toBe(0); // bottom-left pixel's alpha (rows run bottom-up)
      }
    }
    for (const s of [16, 24, 32, 48, 64, 256]) expect(sizes).toContain(s);
  });

  it("the Windows installer refreshes the shell's icon cache after installing", () => {
    const conf = JSON.parse(readFileSync(`${ICONS}/tauri.windows.conf.json`, "utf8"));
    const hooks = conf.bundle.windows.nsis.installerHooks as string;
    const nsh = readFileSync(`${ICONS}/${hooks}`, "utf8");
    expect(nsh).toMatch(/!macro NSIS_HOOK_POSTINSTALL[\s\S]*SHChangeNotify[\s\S]*!macroend/);
  });
});
