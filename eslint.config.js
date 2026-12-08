// What's checked beyond the types. Kept to what finds mistakes: how the code is laid out is nobody's to argue with a
// linter about, and TypeScript already says what's unused or mistyped.
import reactHooks from "eslint-plugin-react-hooks"
import tseslint from "typescript-eslint"

export default tseslint.config(
	{
		// What's built, what isn't ours, and shadcn's components, which are left as its CLI writes them.
		ignores: ["dist/", "shell/", "node_modules/", "probe/", "test/fixtures/", "ui/src/components/ui/"],
	},
	{
		files: ["src/**/*.ts", "test/**/*.ts", "tools/**/*.ts", "ui/**/*.{ts,tsx}"],
		extends: [tseslint.configs.recommended],
		rules: {
			// TypeScript's own check says what's unused (`noUnusedLocals`), and says it with the build's settings.
			"@typescript-eslint/no-unused-vars": "off",
			// Two names taken from one thing, one of which changes, are fine declared together.
			"prefer-const": ["error", { destructuring: "all" }],
		},
	},
	{
		// The emulator stands in for parts of Devvit that aren't typed anywhere it can read: what the SDK sends, what
		// devvit.json holds, what a request's body is. `any` there is said on purpose, many times over.
		files: ["src/**/*.ts", "test/**/*.ts", "tools/**/*.ts"],
		rules: { "@typescript-eslint/no-explicit-any": "off" },
		// Some of these files say so line by line as well, from before there was this.
		linterOptions: { reportUnusedDisableDirectives: "off" },
	},
	{
		// The shell. Its effects sit beside the app's frames, where one that runs when it shouldn't loads a page again.
		files: ["ui/src/**/*.{ts,tsx}"],
		plugins: { "react-hooks": reactHooks },
		rules: {
			// These two and not the plugin's whole set: the rest are for code the React Compiler builds, which this isn't.
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "error",
		},
	},
)
