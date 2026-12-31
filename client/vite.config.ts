import { defineConfig } from "vite";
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
  plugins: [react(), UnoCSS()],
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
