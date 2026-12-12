import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const desktopPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
) as { version?: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __AVALON_APP_VERSION__: JSON.stringify(desktopPkg.version ?? "0.1.0"),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const modulePath = id.replaceAll("\\", "/");
          if (modulePath.includes("commonjsHelpers")) return "react";
          if (modulePath.includes("/src/components/live-desk/")) return "live-desk";
          if (modulePath.includes("/src/components/quant-lab/")) return "quant-lab";
          if (modulePath.includes("/packages/ui-chrome/src/")) return "workspace-chrome";
          if (modulePath.includes("/packages/ipc-client/src/")) return "desktop-ipc";
          if (/\/src\/(drawings|render|indicators)\//.test(modulePath) ||
              modulePath.endsWith("/src/panels/chart-panel.tsx")) return "chart-desk";
          if (modulePath.includes("/node_modules/@ui-sdk/")) return "ui-behaviors";
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(modulePath)) return "react";
          if (/\/node_modules\/(dockview|dockview-core)\//.test(modulePath)) return "dockview";
          if (/\/node_modules\/(lightweight-charts|fancy-canvas)\//.test(modulePath)) return "chart-renderer";
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
