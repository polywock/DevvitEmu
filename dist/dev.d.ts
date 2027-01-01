/** One of a project's own options or actions. What's in General is its `label`, and `helpText` when the pointer rests on that. */
export type DevOption = 
/** Something on or off, drawn as a switch. Off, unless `defaultValue` says. */
{
    type: "boolean";
    label: string;
    helpText?: string;
    defaultValue?: boolean;
}
/** One of a few, drawn as a menu. The first of them, unless `defaultValue` names another's `value`. */
 | {
    type: "select";
    label: string;
    helpText?: string;
    options: readonly {
        label: string;
        value: string;
    }[];
    defaultValue?: string;
}
/** Some text, drawn as a box to type in, which the page has once it's left or Enter is pressed. Empty, unless `defaultValue` says. */
 | {
    type: "string";
    label: string;
    helpText?: string;
    defaultValue?: string;
}
/** Something to do, drawn as a button. Whatever in the app's pages is listening for it, does it. */
 | {
    type: "action";
    label: string;
    helpText?: string;
};
export type DevOptions = Readonly<Record<string, DevOption>>;
/**
 * Types a project's `devOptions`, keeping their names and values, so that `Register` can have the page's calls held
 * to them.
 */
export declare const defineDevOptions: <const T extends DevOptions>(options: T) => T;
/**
 * Where a project says what its options are, so that a name or a value that isn't one is an error as it's typed:
 *
 * ```ts
 * declare module "devvit-emu/dev" {
 * 	interface Register { devOptions: typeof devOptions }
 * }
 * ```
 */
export interface Register {
}
type Known = Register extends {
    devOptions: infer T extends DevOptions;
} ? T : DevOptions;
type ValueOf<O> = O extends {
    type: "boolean";
} ? boolean : O extends {
    type: "select";
    options: readonly {
        value: infer V;
    }[];
} ? V : O extends {
    type: "string";
} ? string : never;
/** The name of a switch, a menu or a text box: anything with a value. */
export type DevOptionName = {
    [Name in keyof Known]: Known[Name] extends {
        type: "action";
    } ? never : Name;
}[keyof Known] & string;
/** The name of an action. */
export type DevActionName = {
    [Name in keyof Known]: Known[Name] extends {
        type: "boolean" | "select" | "string";
    } ? never : Name;
}[keyof Known] & string;
/** What one of those is set to. */
export type DevOptionValue<Name extends DevOptionName> = ValueOf<Known[Name]>;
/** What one of the project's options is set to now. Nothing, anywhere but in the emulator. */
export declare function devOption<Name extends DevOptionName>(name: Name): DevOptionValue<Name> | undefined;
/** Hears each time an option is changed, until what's given back is called. */
export declare function onDevOption<Name extends DevOptionName>(name: Name, listen: (value: DevOptionValue<Name>) => void): () => void;
/**
 * Does something when an action's button is pressed, until what's given back is called. Everything listening for an
 * action does it, in every page there is, and while nothing is, its button can't be pressed.
 */
export declare function onDevAction(name: DevActionName, act: () => void): () => void;
export {};
