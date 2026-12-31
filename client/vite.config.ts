import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import react from "@vitejs/plugin-react";
import UnoCSS from "unocss/vite";
import { icons } from "@iconify-json/lucide";
const names =
  "copy settings send clock-3 image-plus pin search compass book-open history ruler sliders-horizontal chevron-right chevron-left x arrow-up-right layers store smile box check arrow-left trash-2 image-off scale pencil pen-line plus user-round shirt heart bookmark arrow-up arrow-down".split(
    " ",
  );
const proxy = {
  "/api": {
    target: process.env.WIKI_PROXY || "http://127.0.0.1:8000",
    changeOrigin: true,
  },
};
export default defineConfig({
  plugins: [
    react(),
    UnoCSS(),
    {
      name: "catalog-offline-shell",
      apply: "build",
      enforce: "post",
      generateBundle(_, bundle) {
        const worker = readFileSync(
          new URL("./offline.js", import.meta.url),
          "utf8",
        );
        const shell = [
          "/index.html",
          "/mark.svg",
          ...Object.keys(bundle)
            .filter((name) => /^assets\/.*\.(js|css)$/.test(name))
            .map((name) => "/" + name),
        ];
        const manifest = JSON.stringify(shell);
        const html = bundle["index.html"];
        const revision = createHash("sha256")
          .update(worker)
          .update(manifest)
          .update(html?.type === "asset" ? html.source : "")
          .digest("hex");
        this.emitFile({
          type: "asset",
          fileName: "offline.js",
          source: `const shell=${manifest}, revision="${revision}";\n${worker}`,
        });
      },
    },
  ],
  define: {
    __icons__: JSON.stringify(
      Object.fromEntries(
        names.map((n) => {
          const icon =
            icons.icons[n] ?? icons.icons[icons.aliases?.[n]?.parent ?? ""];
          if (!icon) throw Error(n);
          return [n, { width: 24, height: 24, ...icon }];
        }),
      ),
    ),
  },
  server: { proxy },
  preview: { proxy },
});
