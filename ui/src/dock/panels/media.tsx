import { Nothing } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { size } from "@/format"
import { useAsked } from "@/lib/use-asked"
import { about, ago, useShell } from "@/store"
import type { MediaUploads } from "@/types"

/**
 * What the app has uploaded with `media.upload`: each picture or video, with the address the app was given for it.
 * Reddit has no way to take an upload back, so there's none here: starting over is what clears them.
 */
export function Media() {
	const { kept } = useShell()
	const uploads = useAsked<MediaUploads>(about("/__emu/media"), kept.media)?.uploads
	if (!uploads) return null
	if (!uploads.length) return <Nothing>Nothing uploaded</Nothing>
	return (
		<>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2">
				{uploads.slice(0, 200).map((upload) => (
					<figure key={upload.id} className="min-w-0 overflow-hidden rounded-xl bg-(--surface)" data-media={upload.id}>
						<a href={upload.src} target="_blank" rel="noopener noreferrer" className="grid aspect-square place-items-center overflow-hidden bg-[repeating-conic-gradient(var(--surface-2)_0_25%,transparent_0_50%)] bg-size-[16px_16px]">
							{upload.contentType.startsWith("video/") ? <video src={upload.src} muted preload="metadata" className="max-h-full max-w-full" /> : <img src={upload.src} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />}
						</a>
						<StandardTooltip text={upload.url}>
							<figcaption className="truncate px-2.5 py-2 text-xs text-(--muted)">
								{upload.contentType.replace(/^(image|video)\//, "")} · {size(upload.size)} · {ago(upload.at)}
							</figcaption>
						</StandardTooltip>
					</figure>
				))}
			</div>
		</>
	)
}
