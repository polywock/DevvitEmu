/** What the shell remembers from one visit to the next: who's viewing, the theme, the dock's tabs and sizes. */
export const saved = {
	get(key: string, fallback: string): string {
		try {
			return localStorage.getItem(`emu:${key}`) ?? fallback
		} catch {
			return fallback
		}
	},
	set(key: string, value: string): void {
		try {
			localStorage.setItem(`emu:${key}`, value)
		} catch {
			// Private windows may refuse; the choice just won't be remembered.
		}
	},
}
