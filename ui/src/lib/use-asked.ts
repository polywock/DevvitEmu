import { useEffect, useState } from "react"

/**
 * Asks the emulator at `url`, and again whenever `when` changes. Only the latest asking's answer is kept.
 *
 * For a `url` that hasn't been answered yet there's no answer, so what's shown is never another key's. With `keep`,
 * the last answer stands until the new one arrives: right for a list being narrowed as it's typed, which would
 * otherwise empty and fill at every letter.
 */
export function useAsked<T>(url: string | undefined, when: unknown, { keep = false } = {}): T | undefined {
	const [answer, setAnswer] = useState<{ url: string; found: T }>()
	useEffect(() => {
		if (!url) return
		let wanted = true
		void (async () => {
			const found = (await (await fetch(url)).json()) as T
			if (wanted) setAnswer({ url, found })
		})()
		return () => void (wanted = false)
	}, [url, when])
	return answer && (keep || answer.url === url) ? answer.found : undefined
}
