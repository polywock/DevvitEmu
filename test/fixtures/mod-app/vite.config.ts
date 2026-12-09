// How a server-only app has Vite bundle every package into the one file Devvit runs. The emulator loads the source,
// and has to leave the packages to Node all the same: `wrapped-cjs` is CommonJS.
export default {
	ssr: { noExternal: true },
	build: { ssr: "src/index.ts", outDir: "dist/server", rollupOptions: { output: { format: "cjs", entryFileNames: "index.cjs" } } },
}
