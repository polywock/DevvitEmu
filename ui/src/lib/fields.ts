import type { FormField } from "@/types"

/**
 * Reads a form's values from its own elements, by name, as they stand. Fields keep what's typed into them
 * themselves, so nothing is drawn again while someone types and nothing typed is lost when the form is.
 */
export function readFields(form: HTMLFormElement, fields: FormField[], out: Record<string, unknown> = {}): Record<string, unknown> {
	for (const field of fields) {
		if (field.type === "group") {
			readFields(form, field.fields ?? [], out)
			continue
		}
		if (!field.name) continue
		const control = form.elements.namedItem(field.name)
		if (!control) continue
		if (field.type === "boolean") out[field.name] = (control as HTMLInputElement).checked
		else if (field.type === "number") out[field.name] = (control as HTMLInputElement).value === "" ? undefined : Number((control as HTMLInputElement).value)
		else if (field.type === "select") out[field.name] = [...(control as HTMLSelectElement).selectedOptions].map((option) => option.value).filter((value) => value !== "")
		else out[field.name] = (control as HTMLInputElement).value
	}
	return out
}
