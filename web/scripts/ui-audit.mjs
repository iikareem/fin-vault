#!/usr/bin/env node
/**
 * UI audit: counts styling that the UI refresh is removing.
 *   tiny    — text under 12px (text-[11px], text-[0.65rem] …)
 *   radius  — ad-hoc corner radii (rounded-[1.75rem] …) instead of the scale
 *   palette — hard-coded Tailwind palette colors instead of theme tokens
 *
 * Usage: node scripts/ui-audit.mjs [--strict] <files…>
 *   --strict exits 1 if any file has a non-zero count.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TINY_PX = /text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/g;
const TINY_REM = /text-\[0\.(?:[0-6]\d*|7[0-4]\d*)rem\]/g;
const RADIUS = /rounded-(?:(?:t|b|s|e|l|r|ss|se|es|ee|tl|tr|bl|br)-)?\[[^\]]+\]/g;
const PALETTE =
  /(?:bg|text|border|ring|from|to|via|divide|outline|fill|stroke)-(?:stone|emerald|red|sky|amber|indigo|slate|teal|rose|green|blue|gray|zinc|neutral|orange|yellow|lime|cyan|violet|purple|pink|fuchsia)-\d{2,3}/g;

function count(re, text) {
  return (text.match(re) ?? []).length;
}

export function auditSource(text) {
  return {
    tinyText: count(TINY_PX, text) + count(TINY_REM, text),
    adHocRadius: count(RADIUS, text),
    palette: count(PALETTE, text),
  };
}

function main(argv) {
  const strict = argv.includes("--strict");
  const files = argv.filter((a) => a !== "--strict");
  let dirty = false;
  for (const file of files) {
    const r = auditSource(readFileSync(file, "utf8"));
    if (r.tinyText || r.adHocRadius || r.palette) dirty = true;
    console.log(
      `${file}  tiny=${r.tinyText} radius=${r.adHocRadius} palette=${r.palette}`,
    );
  }
  if (strict && dirty) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
