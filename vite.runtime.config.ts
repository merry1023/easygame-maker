import { defineConfig } from "vite";

const entry = process.env.EGM_ENTRY; // rapier・cannon

// ゲーム本体を1本の通常のscriptにする(sandboxのiframeや file:// で読めるように)
export default defineConfig({
  publicDir: false,
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    outDir: "public",
    emptyOutDir: false,
    // 物理エンジンは大きいので、使うゲームだけが読み込む別のファイルにする
    lib: { entry: entry ? `src/physics/${entry}.ts` : "src/runtime/player.ts", formats: ["iife"], name: "egmRuntime",
      fileName: () => (entry ? `physics-${entry}.js` : "runtime.js") },
  },
});
