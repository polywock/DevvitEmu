// Builds the shell, the page the emulator shows, into ../shell: one page, one module and one stylesheet, and the
// shell's font's files in fonts/, which the emulator serves as they are. React and everything else it uses goes into the build, so a project that installs the
// emulator installs none of it.
import path from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const here = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
	root: here,
	// The emulator serves the shell's files under /__emu/, and the page itself at every other path.
	base: "/__emu/",
	plugins: [react(), tailwindcss()],
	resolve: { alias: { "@": path.join(here, "src") } },
	build: {
		outDir: path.join(here, "../shell"),
		emptyOutDir: true,
		modulePreload: { polyfill: false },
		// One module on purpose: it's served from this machine, and one file is one thing to keep in step.
		chunkSizeWarningLimit: 1000,
		rollupOptions: {
			// Names that stay the same from build to build, since the build is committed. A font's file keeps its own,
			// as there are many of them.
			output: {
				entryFileNames: "shell.js",
				assetFileNames: (asset) => (/\.woff2?$/.test(asset.names[0] ?? "") ? "fonts/[name][extname]" : "shell[extname]"),
			},
		},
	},
})
