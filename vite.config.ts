import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { brand } from "./brand/brand";

/** Puts the brand into the two files a phone reads before the app itself: the page and the install details. */
function branding(): Plugin {
  const theme = readFileSync(new URL("./brand/theme.css", import.meta.url), "utf8");
  const [, light, dark] = /--ground:\s*light-dark\((#\w+),\s*(#\w+)\)/.exec(theme) ?? [];
  if (!light || !dark) throw new Error("brand/theme.css needs --ground: light-dark(#light, #dark)");
  const values: Record<string, string> = { NAME: brand.name, LANGUAGE: brand.language, GROUND_LIGHT: light, GROUND_DARK: dark, MODE: ["day", "read"].includes(brand.startingMode) ? brand.startingMode : "night" };
  const png = (size: number) => ({ src: `/icons/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" });
  const ground = brand.startingMode === "night" ? dark : light;
  const manifest = {
    id: "/", name: brand.name, short_name: brand.shortName, lang: brand.language, start_url: "/", scope: "/", display: "standalone",
    background_color: ground, theme_color: ground,
    icons: [png(192), png(512), { ...png(512), purpose: "maskable" }],
  };
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return {
    name: "branding",
    transformIndexHtml: (html) => html.replace(/%([A-Z_]+)%/g, (whole, key: string) => (key in values ? escape(values[key]!) : whole)),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: JSON.stringify(manifest) });
    },
  };
}

/** The PDF reader fetches these only when a file needs them: scanned pages, or fonts a PDF doesn't carry. */
function pdfHelpers(): Plugin {
  return {
    name: "pdf-helpers",
    generateBundle() {
      for (const folder of ["wasm", "standard_fonts"]) {
        const from = new URL(`./node_modules/pdfjs-dist/${folder}/`, import.meta.url);
        for (const file of readdirSync(from)) {
          if (!file.startsWith("quickjs")) this.emitFile({ type: "asset", fileName: `pdf/${folder}/${file}`, source: readFileSync(new URL(file, from)) });
        }
      }
    },
  };
}

export default defineConfig({
  root: "web",
  plugins: [branding(), pdfHelpers()],
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0, target: "es2022" },
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  server: { proxy: { "/api": "http://localhost:8787" } },
});
