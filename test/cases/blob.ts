import { asked } from "./api.ts"
import { refusal, setting, type Suite } from "./run.ts"

/**
 * Blob storage, from an app whose devvit.json asks for it with `"blob": true`. devvit.json's own schema says it "is
 * not yet publicly available": an app asks for it, and Reddit has to let it have it. The probe hasn't been let, so
 * what's recorded is what an app that asked and wasn't let is answered. `node tools/record.ts --blob` uploads the
 * probe asking for it, and runs this suite alone.
 *
 * The cases are handed `blob`: `@devvit/blob`'s `newS3Client` and the S3 commands they send, which the probe passes
 * in, since these files import nothing from outside.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Where the object the cases put is, under the app's own part of the storage. */
const PATH = "probe-case/object.json"

/** A path as it comes back, with whatever Reddit put before the app's own part said to be there and not what it is. */
const pathOf = (key: string | undefined) => (!key ? key : key === PATH ? PATH : key.endsWith(`/${PATH}`) ? `<a prefix>/${PATH}` : "<another path>")

export const blob: Suite = {
	subject: (sdk) => sdk,
	// The cases put and take away the same object.
	atOnce: 1,
	cases: {
		"a client for the app's storage": async (sdk) => asked(async () => (await sdk.blob.newS3Client(), "given"), await setting(sdk)),
		"an object put, read back, listed and taken away": async (sdk) => {
			const { newS3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, DeleteObjectCommand } = sdk.blob
			const known = await setting(sdk)
			let client: any
			try {
				client = await newS3Client()
			} catch (error) {
				return `(not asked: there's no client: ${refusal(error)})`
			}
			const send = (command: unknown) => client.send(command)
			try {
				return {
					put: await asked(async () => (await send(new PutObjectCommand({ Bucket: "", Key: PATH, Body: '{"probe":true}', ContentType: "application/json" })), "ok"), known),
					"read back": await asked(async () => {
						const got = await send(new GetObjectCommand({ Bucket: "", Key: PATH }))
						return { body: await got.Body.transformToString(), type: got.ContentType }
					}, known),
					"asked about": await asked(async () => {
						const got = await send(new HeadObjectCommand({ Bucket: "", Key: PATH }))
						return { length: got.ContentLength, type: got.ContentType }
					}, known),
					listed: await asked(async () => {
						const got = await send(new ListObjectsV2Command({ Bucket: "", Prefix: "probe-case/" }))
						return (got.Contents ?? []).map((object: any) => ({ path: pathOf(object.Key), size: object.Size }))
					}, known),
					"taken away": await asked(async () => (await send(new DeleteObjectCommand({ Bucket: "", Key: PATH })), "ok"), known),
					"read after": await asked(async () => (await (await send(new GetObjectCommand({ Bucket: "", Key: PATH }))).Body.transformToString(), "still there"), known),
				}
			} finally {
				await send(new DeleteObjectCommand({ Bucket: "", Key: PATH })).catch(() => undefined)
			}
		},
	},
}
