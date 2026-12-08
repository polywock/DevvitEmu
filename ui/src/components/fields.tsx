import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { FormField } from "@/types"

const Help = ({ text }: { text?: string }) => (text ? <small className="mt-0.5 block text-xs text-muted-foreground">{text}</small> : null)

/**
 * One of a form's fields, or a group of them: the same for a form the app shows, a form the shell asks, and the
 * app's settings. Each keeps what's typed into it itself, and `readFields` reads them when the form is sent.
 */
export function Field({ field, initial }: { field: FormField; initial?: Record<string, unknown> }) {
	const common = { name: field.name, required: field.required, disabled: field.disabled }
	if (field.type === "group") {
		return (
			<fieldset className="mb-3 min-w-0">
				<legend className="font-bold">{field.label}</legend>
				<Help text={field.helpText} />
				{(field.fields ?? []).map((child) => (
					<Field key={child.name ?? child.label} field={child} initial={initial} />
				))}
			</fieldset>
		)
	}
	const value = (field.name ? initial?.[field.name] : undefined) ?? field.defaultValue
	if (field.type === "boolean") {
		return (
			<label className="my-3 flex flex-wrap items-center gap-2">
				{/* Base UI's checkbox puts a hidden one in the form, with the name, for readFields to read. */}
				<Checkbox {...common} defaultChecked={!!value} />
				<span className="font-semibold">{field.label}</span>
				{field.helpText && (
					<span className="basis-full">
						<Help text={field.helpText} />
					</span>
				)}
			</label>
		)
	}
	let control
	if (field.type === "paragraph") control = <Textarea {...common} rows={4} placeholder={field.placeholder} defaultValue={String(value ?? "")} />
	else if (field.type === "select") {
		const chosen = [value ?? []].flat().map(String)
		const options = (field.options ?? []).map((option) => (
			<NativeSelectOption key={option.value} value={option.value}>
				{option.label}
			</NativeSelectOption>
		))
		// shadcn's select is one line high, with an arrow, which is no way to show a choice of several. That one is
		// the browser's own list, drawn as shadcn's inputs are.
		control = field.multiSelect ? (
			<select {...common} multiple defaultValue={chosen} className="min-h-24 w-full rounded-lg border border-input px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30">
				{options}
			</select>
		) : (
			<NativeSelect {...common} defaultValue={chosen[0] ?? ""} className="w-full">
				{!field.required && <NativeSelectOption value="">—</NativeSelectOption>}
				{options}
			</NativeSelect>
		)
	} else {
		control = (
			<Input
				type={field.type === "number" ? "number" : field.isSecret ? "password" : "text"}
				step={field.type === "number" ? "any" : undefined}
				{...common}
				placeholder={field.type === "image" ? "Image URL" : field.placeholder}
				defaultValue={String(value ?? "")}
			/>
		)
	}
	return (
		<label className="my-3 block">
			<span className="mb-1 block font-semibold">
				{field.label}
				{field.required ? " *" : ""}
			</span>
			{control}
			<Help text={field.helpText} />
		</label>
	)
}
