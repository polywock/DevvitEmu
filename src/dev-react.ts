// `devvit-emu/dev-react`: what's in dev.ts, as React hooks. Apart from it, so that a project without React needs none.

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { devOption, onDevAction, onDevOption, type DevActionName, type DevOptionName, type DevOptionValue } from "./dev.ts"

/** What one of the project's options is set to, kept up with as it's changed. Nothing, anywhere but in the emulator. */
export function useDevOption<Name extends DevOptionName>(name: Name): DevOptionValue<Name> | undefined {
	const subscribe = useCallback((changed: () => void) => onDevOption(name, changed), [name])
	return useSyncExternalStore(subscribe, () => devOption(name), () => undefined)
}

/** Does something when an action's button is pressed, for as long as the component is mounted. */
export function useDevAction(name: DevActionName, act: () => void): void {
	// The newest of it, so that one written in place is no reason to stop listening and begin again.
	const newest = useRef(act)
	useEffect(() => {
		newest.current = act
	})
	useEffect(() => onDevAction(name, () => newest.current()), [name])
}
