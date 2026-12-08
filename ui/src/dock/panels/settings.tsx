import { type FormEvent, useRef, useState } from "react"
import { toast } from "@/actions"
import { Field } from "@/components/fields"
import { Section } from "@/components/reddit"
import { Button } from "@/components/ui/button"
import { act } from "@/emu"
import { readFields } from "@/lib/fields"
import { useShell, viewerUser } from "@/store"
import type { FormField, Setting } from "@/types"

/**
 * The app's settings, as the form a moderator fills in when installing it and the values a developer sets for the
 * app itself. Saving runs each setting's own check in the app, as Reddit does, and says what it refused.
 */
export function Settings() {
	const s = useShell()
	const data = s.data!
	const moderator = viewerUser(s)?.moderator
	const [refused, setRefused] = useState<Record<string, string>>({})
	// A form that has just been saved is made again, so that what it shows is what was kept.
	const [made, setMade] = useState(0)
	const form = useRef<HTMLFormElement>(null)
	const field = (setting: Setting): FormField => ({
		type: setting.type === "multiSelect" ? "select" : setting.type,
		multiSelect: setting.type === "multiSelect",
		name: setting.name,
		label: setting.label,
		helpText:
			[refused[setting.name] && `✗ ${refused[setting.name]}`, setting.helpText, setting.isSecret && (setting.isSet ? "A secret, and set. Type to replace it." : "A secret, not set yet.")].filter(Boolean).join(" · ") ||
			undefined,
		placeholder: setting.placeholder,
		options: setting.options,
		isSecret: setting.isSecret,
		disabled: setting.scope === "subreddit" && !moderator,
		defaultValue: setting.value ?? setting.defaultValue,
	})
	const section = (scope: Setting["scope"], label: string, helpText?: string): FormField[] => {
		const settings = data.settings.filter((setting) => setting.scope === scope)
		if (!settings.length) return []
		const groups = [...new Set(settings.map((setting) => setting.group))]
		return [
			{
				type: "group",
				label,
				...(helpText ? { helpText } : {}),
				fields: groups.flatMap((group) =>
					group ? [{ type: "group", label: group, fields: settings.filter((setting) => setting.group === group).map(field) }] : settings.filter((setting) => !setting.group).map(field),
				),
			},
		]
	}
	const fields = [
		...section("subreddit", `r/${data.subreddit.name}`, moderator ? undefined : "Only a moderator can change these."),
		...section("global", "The app"),
	]
	const save = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		if (!form.current) return
		const values = readFields(form.current, fields)
		// What only a moderator may change isn't anyone else's to send.
		if (!moderator) for (const setting of data.settings) if (setting.scope === "subreddit") delete values[setting.name]
		// A secret left blank is a secret left alone.
		for (const setting of data.settings) if (setting.isSecret && values[setting.name] === "") delete values[setting.name]
		const answer = await act("settings", { values })
		setRefused(answer.ok ? {} : answer.errors)
		if (!answer.ok) return
		toast("Settings saved", undefined, "success")
		setMade(made + 1)
	}
	return (
		// Smaller than a dialog's form, as everything in the dock is, with each of the two kinds of setting under a
		// heading of the dock's own.
		<form key={`${made} ${moderator}`} ref={form} onSubmit={save} className="text-[13px] [&_label]:my-2.5">
			{fields.map((section) => (
				<Section key={section.label} title={section.label} className="mb-4">
					{section.helpText && <p className="text-xs text-(--muted)">{section.helpText}</p>}
					{(section.fields ?? []).map((one) => (
						<Field key={one.name ?? one.label} field={one} />
					))}
				</Section>
			))}
			<div className="sticky bottom-0 -mx-4 flex justify-end border-t border-(--line) bg-(--bg) px-4 py-2">
				<Button type="submit" size="sm" className="rounded-full px-4">
					Save
				</Button>
			</div>
		</form>
	)
}
