// Polyfills for jsdom environment used by Vitest

if (typeof Element !== "undefined" && typeof Element.prototype.getAnimations !== "function") {
  Element.prototype.getAnimations = () => [];
}

if (typeof globalThis.CSS === "undefined") {
  (globalThis as unknown as { CSS: { escape?: (value: string) => string; supports?: () => boolean } }).CSS = {};
}

if (typeof globalThis.CSS.escape !== "function") {
  // CSSOM CSS.escape(ident) polyfill for @ui-sdk/core label[for=...] lookups in jsdom
  globalThis.CSS.escape = (value: string): string => {
    const str = String(value);
    const length = str.length;
    let result = "";
    for (let index = 0; index < length; index++) {
      const codeUnit = str.charCodeAt(index);
      if (codeUnit === 0x0000) {
        result += "\uFFFD";
        continue;
      }
      if (
        (codeUnit >= 0x0001 && codeUnit <= 0x001f) ||
        codeUnit === 0x007f ||
        (index === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
        (index === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && str.charCodeAt(0) === 0x002d)
      ) {
        result += "\\" + codeUnit.toString(16) + " ";
        continue;
      }
      if (index === 0 && length === 1 && codeUnit === 0x002d) {
        result += "\\" + str.charAt(index);
        continue;
      }
      if (
        codeUnit >= 0x0080 ||
        codeUnit === 0x002d ||
        codeUnit === 0x005f ||
        (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
        (codeUnit >= 0x0041 && codeUnit <= 0x005a) ||
        (codeUnit >= 0x0061 && codeUnit <= 0x007a)
      ) {
        result += str.charAt(index);
        continue;
      }
      result += "\\" + str.charAt(index);
    }
    return result;
  };
}

if (typeof globalThis.CSS.supports !== "function") {
  globalThis.CSS.supports = () => false;
}
