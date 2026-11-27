const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface ImageInfo {
  kind: "png" | "svg";
  /** Undefined when it cannot be determined (SVG without width/height/viewBox). */
  width: number | undefined;
  height: number | undefined;
  /** Hard problems that make the file unusable as an icon. */
  problems: string[];
}

/** PNG dimensions live in the IHDR chunk, which must directly follow the 8-byte signature. */
export function parsePng(bytes: Buffer): ImageInfo | undefined {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  if (bytes.toString("latin1", 12, 16) !== "IHDR") return { kind: "png", width: undefined, height: undefined, problems: ["first chunk is not IHDR"] };
  return { kind: "png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), problems: [] };
}

const SVG_NS = /\sxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/;

function length(value: string | undefined): number | undefined {
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/.exec(value ?? "");
  return m ? Number(m[1]) : undefined; // %, em, etc. have no absolute size
}

/** Basic header checks only; this is not an XML parser. */
export function parseSvg(bytes: Buffer): ImageInfo | undefined {
  const text = bytes.toString("utf8").replace(/^﻿/, "");
  if (!/^\s*(<\?xml|<!--|<!DOCTYPE|<svg)/i.test(text)) return undefined;
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return undefined;

  const problems: string[] = [];
  if (!SVG_NS.test(tag)) problems.push('root <svg> lacks xmlns="http://www.w3.org/2000/svg"');
  if (!/<\/svg\s*>\s*$/i.test(text) && !/\/>\s*$/.test(text)) problems.push("no closing </svg>");
  if (/<script\b/i.test(text) || /\son[a-z]+\s*=/i.test(tag)) problems.push("contains script (icons must be static)");

  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  let width = length(attr("width"));
  let height = length(attr("height"));
  if (width === undefined || height === undefined) {
    const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
    if (box?.length === 4 && box.every(Number.isFinite)) {
      width ??= box[2];
      height ??= box[3];
    }
  }
  return { kind: "svg", width, height, problems };
}

export function parseImage(bytes: Buffer): ImageInfo | undefined {
  return parsePng(bytes) ?? parseSvg(bytes);
}
