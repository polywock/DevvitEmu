// `devvit-emu/dev-react`: what's in dev.ts, as React hooks. Apart from it, so that a project without React needs none.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { devOption, onDevAction, onDevOption } from "./dev.js";
/** What one of the project's options is set to, kept up with as it's changed. Nothing, anywhere but in the emulator. */
export function useDevOption(name) {
    const subscribe = useCallback((changed) => onDevOption(name, changed), [name]);
    return useSyncExternalStore(subscribe, () => devOption(name), () => undefined);
}
/** Does something when an action's button is pressed, for as long as the component is mounted. */
export function useDevAction(name, act) {
    // The newest of it, so that one written in place is no reason to stop listening and begin again.
    const newest = useRef(act);
    useEffect(() => {
        newest.current = act;
    });
    useEffect(() => onDevAction(name, () => newest.current()), [name]);
}
