/**
 * vite.config.js —— 新地图独立工程的构建配置
 *
 * 从原仓库 web/vite.config.js 拆出来的，保留了三处必要设置：
 *   1. `@` → src/（模块内部大量使用 `@/api/...`、`@/engine/...`、`@/assets/...`）
 *   2. TEMP/TMP 指到项目内 .tmp/（Windows 上 esbuild 删临时文件会撞权限问题）
 *   3. watch 忽略编辑器原子写入留下的临时目录（否则 chokidar 撞 EBUSY 把 dev server 打挂）
 *
 * 与原工程相比去掉的部分：/api 代理（独立工程不请求任何后端接口）。
 */
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { mkdirSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

const projectTempDir = fileURLToPath(new URL("./.tmp/", import.meta.url));
mkdirSync(projectTempDir, { recursive: true });
process.env.TEMP = projectTempDir;
process.env.TMP = projectTempDir;

export default defineConfig({
  plugins: [vue()],

  resolve: {
    alias: {
      // 全工程统一用 @/ 指向 src/，不要写 ../..
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },

  server: {
    host: "127.0.0.1",
    port: 5180,
    strictPort: false,
    watch: {
      ignored: ["**/.tmp/**", "**/*.tmpdir/**", "**/.*.tmpdir/**"],
    },
  },

  build: {
    // three 本身就有 ~600KB，这套场景的合理上限
    chunkSizeWarningLimit: 1200,
    assetsInlineLimit: 4096,
  },
});
