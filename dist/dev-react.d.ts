import { type DevActionName, type DevOptionName, type DevOptionValue } from "./dev.ts";
/** What one of the project's options is set to, kept up with as it's changed. Nothing, anywhere but in the emulator. */
export declare function useDevOption<Name extends DevOptionName>(name: Name): DevOptionValue<Name> | undefined;
/** Does something when an action's button is pressed, for as long as the component is mounted. */
export declare function useDevAction(name: DevActionName, act: () => void): void;
