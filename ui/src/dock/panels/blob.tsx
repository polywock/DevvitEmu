import { Line, Nothing } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { size } from "@/format"
import { useAsked } from "@/lib/use-asked"
import { about, ago, useShell } from "@/store"
import type { BlobObjects } from "@/types"

/** What the app has put in blob storage: each object's path, size and type. */
export function Blob() {
	const { kept } = useShell()
	const objects = useAsked<BlobObjects>(about("/__emu/blob"), kept.blob)?.objects
	if (!objects) return null
	if (!objects.length) return <Nothing>Nothing stored</Nothing>
	return (
		<>
			{objects.slice(0, 400).map((object) => (
				<Line
					key={object.key}
					title={
						<StandardTooltip text={object.key}>
							<span>{object.key}</span>
						</StandardTooltip>
					}
					under={`${object.type} · ${size(object.size)} · ${ago(object.at)}`}
				/>
			))}
		</>
	)
}
