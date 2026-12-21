import { defineConfig, presetWind3 } from "unocss";
export default defineConfig({
  presets: [presetWind3()],
  shortcuts: {
    lineup: "flex items-center gap-2",
    between: "flex items-center justify-between gap-3",
    stack: "flex flex-col gap-3",
  },
});
