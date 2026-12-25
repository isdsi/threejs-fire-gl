import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const audioSrcDir = path.resolve(__dirname, "src/audio");

function copyAudioWorkletPlugin() {
  const files = ["worklet.js", "fire-dsp.js"];
  return {
    name: "copy-audio-worklet",
    configureServer(server) {
      server.middlewares.use("/fire-audio", (req, res, next) => {
        const clean = path.basename((req.url || "").split("?")[0]);
        if (files.includes(clean)) {
          const fp = path.join(audioSrcDir, clean);
          if (fs.existsSync(fp)) {
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
            fs.createReadStream(fp).pipe(res);
            return;
          }
        }
        next();
      });
    },
    closeBundle() {
      const outDir = path.resolve(__dirname, "dist/audio");
      fs.mkdirSync(outDir, { recursive: true });
      for (const f of files) {
        const src = path.join(audioSrcDir, f);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(outDir, f));
        }
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  root: command === "serve" ? path.resolve(__dirname, "demo") : __dirname,
  plugins: [copyAudioWorkletPlugin()],
  resolve: {
    alias: {
      "threejs-fire-gl": path.resolve(__dirname, "src/index.js"),
    },
  },
  server: {
    host: true,
    port: 5173,
    fs: {
      allow: [__dirname],
    },
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    lib: {
      entry: path.resolve(__dirname, "src/index.js"),
      name: "ThreeFireGL",
      formats: ["es"],
      fileName: () => "threejs-fire-gl.es.js",
    },
    rollupOptions: {
      external: ["three"],
    },
  },
}));
