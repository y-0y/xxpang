import { defineConfig } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// Main and preload are bundled as CommonJS; runtime dependencies listed in
// package.json "dependencies" stay external and load from node_modules.
// The preload runs sandboxed, so it may only import `electron`.
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [svelte()]
  }
})
