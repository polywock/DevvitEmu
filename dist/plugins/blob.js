import { createHash, randomUUID } from "node:crypto";
import { LimitError, readable, REDDIT_LIMITS } from "../limits.js";
/**
 * `@devvit/blob`, which is S3. Devvit asks the platform where an installation's storage is, then hands the app an
 * ordinary S3 client pointed at Reddit's bucket and confined to the installation's own folder in it. So the emulator
 * says where (`GetConfig`), and answers the client's requests to that bucket itself, as S3 would: the commands
 * Reddit's documentation lists as supported, kept in memory.
 */
const BUCKET = "devvit-emu-blob";
const REGION = "us-east-1";
const NAMESPACE = "http://s3.amazonaws.com/doc/2006-03-01/";
const escape = (text) => text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const xml = (status, body, headers = {}) => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, { status, headers: { "content-type": "application/xml", ...headers } });
/** An error as S3 words one. The SDK turns `code` into the name of the error it throws. */
const failure = (status, code, message, key) => xml(status, `<Error><Code>${code}</Code><Message>${escape(message)}</Message>${key === undefined ? "" : `<Key>${escape(key)}</Key>`}<RequestId>devvit-emu</RequestId></Error>`);
/**
 * The body of an upload the SDK sent in pieces, each prefixed with its length, with a checksum trailing after the
 * last: how it sends a stream it can't measure first.
 */
function unchunk(bytes) {
    const pieces = [];
    let at = 0;
    while (at < bytes.length) {
        const lineEnd = bytes.indexOf("\r\n", at);
        if (lineEnd < 0)
            break;
        const size = Number.parseInt(bytes.subarray(at, lineEnd).toString("latin1").split(";")[0], 16);
        if (!Number.isFinite(size) || size === 0)
            break;
        pieces.push(bytes.subarray(lineEnd + 2, lineEnd + 2 + size));
        at = lineEnd + 2 + size + 2;
    }
    return Buffer.concat(pieces);
}
export function createBlob(world, limits = REDDIT_LIMITS) {
    const objects = new Map();
    const uploads = new Map();
    const refuse = (limit, code, text) => {
        const error = new LimitError(limit, text);
        world.record("error", error.message);
        return failure(400, code, error.message);
    };
    const prefixOf = (metadata) => `installations/${metadata?.["devvit-subreddit"]?.values[0] ?? "installation"}`;
    /** A key as the app wrote it: without the folder Devvit puts every installation's keys in. */
    const shown = (key) => key.replace(/^installations\/[^/]+\//, "");
    const stored = () => [...objects.values()].reduce((total, object) => total + object.bytes.length, 0);
    const put = (key, bytes, type, meta, etag = `"${md5(bytes)}"`) => {
        const growth = bytes.length - (objects.get(key)?.bytes.length ?? 0);
        if (stored() + growth > limits.blobStorage) {
            return refuse("blobStorage", "QuotaExceeded", `Blob storage holds ${readable(stored())}, and this would take it past the ${readable(limits.blobStorage)} Reddit allows an installation.`);
        }
        const object = { bytes, type, etag, at: Date.now(), meta };
        objects.set(key, object);
        world.changed("blob");
        return object;
    };
    const objectHeaders = (object) => ({
        "content-type": object.type,
        etag: object.etag,
        "last-modified": new Date(object.at).toUTCString(),
        "accept-ranges": "bytes",
        ...Object.fromEntries(Object.entries(object.meta).map(([name, value]) => [`x-amz-meta-${name}`, value])),
    });
    const list = (query, version) => {
        const prefix = query.get("prefix") ?? "";
        const delimiter = query.get("delimiter") ?? "";
        const max = Math.min(Math.max(Number(query.get("max-keys") ?? 1000) || 1000, 1), 1000);
        const after = version === 2 ? (query.get("continuation-token") ?? query.get("start-after") ?? "") : (query.get("marker") ?? "");
        const keys = [...objects.keys()].filter((key) => key.startsWith(prefix) && key > after).sort();
        const contents = [];
        const folders = new Set();
        let last = "";
        let truncated = false;
        for (const key of keys) {
            if (contents.length + folders.size >= max) {
                truncated = true;
                break;
            }
            last = key;
            const cut = delimiter ? key.indexOf(delimiter, prefix.length) : -1;
            if (cut >= 0) {
                folders.add(key.slice(0, cut + delimiter.length));
                continue;
            }
            const object = objects.get(key);
            contents.push(`<Contents><Key>${escape(key)}</Key><LastModified>${new Date(object.at).toISOString()}</LastModified><ETag>${escape(object.etag)}</ETag><Size>${object.bytes.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`);
        }
        const next = truncated ? (version === 2 ? `<NextContinuationToken>${escape(last)}</NextContinuationToken>` : `<NextMarker>${escape(last)}</NextMarker>`) : "";
        return xml(200, `<ListBucketResult xmlns="${NAMESPACE}"><Name>${BUCKET}</Name><Prefix>${escape(prefix)}</Prefix>${version === 2 ? `<KeyCount>${contents.length + folders.size}</KeyCount>` : `<Marker>${escape(after)}</Marker>`}` +
            `<MaxKeys>${max}</MaxKeys>${delimiter ? `<Delimiter>${escape(delimiter)}</Delimiter>` : ""}<IsTruncated>${truncated}</IsTruncated>${contents.join("")}` +
            `${[...folders].map((folder) => `<CommonPrefixes><Prefix>${escape(folder)}</Prefix></CommonPrefixes>`).join("")}${next}</ListBucketResult>`);
    };
    const get = (key, range, head) => {
        const object = objects.get(key);
        // A HEAD has no body to say why, so it's the status alone that says the key isn't there.
        if (!object)
            return head ? new Response(null, { status: 404 }) : failure(404, "NoSuchKey", "The specified key does not exist.", key);
        const size = object.bytes.length;
        const headers = objectHeaders(object);
        if (!range)
            return new Response(head ? null : new Uint8Array(object.bytes), { status: 200, headers: { ...headers, "content-length": String(size) } });
        const asked = /^bytes=(\d*)-(\d*)$/.exec(range);
        let from = asked?.[1] ? Number(asked[1]) : undefined;
        let to = asked?.[2] ? Number(asked[2]) : undefined;
        // "bytes=-n" is the last n bytes.
        if (from === undefined && to !== undefined)
            [from, to] = [Math.max(size - to, 0), size - 1];
        if (!asked || from === undefined || from >= size || (to !== undefined && to < from)) {
            return failure(416, "InvalidRange", "The requested range is not satisfiable");
        }
        const end = Math.min(to ?? size - 1, size - 1);
        const part = object.bytes.subarray(from, end + 1);
        return new Response(head ? null : new Uint8Array(part), { status: 206, headers: { ...headers, "content-length": String(part.length), "content-range": `bytes ${from}-${end}/${size}` } });
    };
    return {
        service: {
            async GetConfig(_req, metadata) {
                return { bucket: BUCKET, region: REGION, pathPrefix: prefixOf(metadata), credentials: { accessKey: "devvit-emu", secretKey: "devvit-emu", sessionToken: "devvit-emu" } };
            },
        },
        /** Whether an address is the emulated bucket's, in either of the two ways S3 writes one. */
        owns: (url) => url.hostname === `${BUCKET}.s3.${REGION}.amazonaws.com` || (url.hostname === `s3.${REGION}.amazonaws.com` && url.pathname.startsWith(`/${BUCKET}`)),
        /** Answers one of the S3 client's requests. */
        async answer(request) {
            const url = new URL(request.url);
            const path = url.hostname.startsWith(`${BUCKET}.`) ? url.pathname : url.pathname.slice(BUCKET.length + 1);
            const key = decodeURIComponent(path.replace(/^\//, ""));
            const query = url.searchParams;
            const method = request.method.toUpperCase();
            const unsupported = (command) => failure(403, "AccessDenied", `${command} isn't one of the commands Reddit's blob storage supports.`);
            if (method === "GET" || method === "HEAD") {
                if (!key)
                    return method === "HEAD" ? unsupported("HeadBucket") : list(query, query.get("list-type") === "2" ? 2 : 1);
                const uploadId = query.get("uploadId");
                if (uploadId) {
                    const upload = uploads.get(uploadId);
                    if (!upload)
                        return failure(404, "NoSuchUpload", "The specified upload does not exist.");
                    const parts = [...upload.parts].sort(([a], [b]) => a - b).map(([number, part]) => `<Part><PartNumber>${number}</PartNumber><ETag>${escape(part.etag)}</ETag><Size>${part.bytes.length}</Size></Part>`);
                    return xml(200, `<ListPartsResult xmlns="${NAMESPACE}"><Bucket>${BUCKET}</Bucket><Key>${escape(key)}</Key><UploadId>${uploadId}</UploadId><IsTruncated>false</IsTruncated>${parts.join("")}</ListPartsResult>`);
                }
                return get(key, request.headers.get("range"), method === "HEAD");
            }
            if (method === "DELETE") {
                if (query.has("uploadId"))
                    uploads.delete(query.get("uploadId"));
                else if (objects.delete(key))
                    world.changed("blob");
                return new Response(null, { status: 204 });
            }
            if (Buffer.byteLength(shown(key)) > limits.blobPath)
                return refuse("blobPath", "KeyTooLongError", `The path of this object is ${Buffer.byteLength(shown(key))} bytes. Reddit's limit is ${limits.blobPath}.`);
            const type = request.headers.get("content-type") ?? "application/octet-stream";
            const meta = Object.fromEntries([...request.headers].filter(([name]) => name.startsWith("x-amz-meta-")).map(([name, value]) => [name.slice("x-amz-meta-".length), value]));
            let bytes = Buffer.from(await request.arrayBuffer());
            if (bytes.length > limits.blobRequest)
                return refuse("blobRequest", "EntityTooLarge", `This request to blob storage is ${readable(bytes.length)}. Reddit's limit is ${readable(limits.blobRequest)}.`);
            if ((request.headers.get("content-encoding") ?? "").includes("aws-chunked") || (request.headers.get("x-amz-content-sha256") ?? "").startsWith("STREAMING-"))
                bytes = unchunk(bytes);
            if (method === "PUT") {
                if (request.headers.has("x-amz-copy-source"))
                    return unsupported(query.has("partNumber") ? "UploadPartCopy" : "CopyObject");
                const uploadId = query.get("uploadId");
                if (uploadId) {
                    const upload = uploads.get(uploadId);
                    if (!upload)
                        return failure(404, "NoSuchUpload", "The specified upload does not exist.");
                    const etag = `"${md5(bytes)}"`;
                    upload.parts.set(Number(query.get("partNumber")), { bytes, etag });
                    return new Response(null, { status: 200, headers: { etag } });
                }
                const made = put(key, bytes, type, meta);
                return made instanceof Response ? made : new Response(null, { status: 200, headers: { etag: made.etag } });
            }
            if (method === "POST") {
                if (query.has("uploads")) {
                    const uploadId = randomUUID();
                    uploads.set(uploadId, { key, type, meta, parts: new Map() });
                    return xml(200, `<InitiateMultipartUploadResult xmlns="${NAMESPACE}"><Bucket>${BUCKET}</Bucket><Key>${escape(key)}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`);
                }
                const uploadId = query.get("uploadId");
                if (uploadId) {
                    const upload = uploads.get(uploadId);
                    if (!upload)
                        return failure(404, "NoSuchUpload", "The specified upload does not exist.");
                    // The parts it names, in the order it names them, are the object.
                    const numbers = [...bytes.toString("utf8").matchAll(/<PartNumber>\s*(\d+)\s*<\/PartNumber>/g)].map((match) => Number(match[1]));
                    const parts = numbers.map((number) => upload.parts.get(number));
                    if (!numbers.length || parts.some((part) => !part))
                        return failure(400, "InvalidPart", "One or more of the specified parts could not be found.");
                    const whole = Buffer.concat(parts.map((part) => part.bytes));
                    const etag = `"${md5(Buffer.concat(parts.map((part) => Buffer.from(part.etag.replace(/"/g, ""), "hex"))))}-${parts.length}"`;
                    const made = put(upload.key, whole, upload.type, upload.meta, etag);
                    if (made instanceof Response)
                        return made;
                    uploads.delete(uploadId);
                    return xml(200, `<CompleteMultipartUploadResult xmlns="${NAMESPACE}"><Bucket>${BUCKET}</Bucket><Key>${escape(key)}</Key><ETag>${escape(etag)}</ETag></CompleteMultipartUploadResult>`);
                }
                if (query.has("delete"))
                    return unsupported("DeleteObjects");
                if (query.has("select"))
                    return failure(501, "NotImplemented", "devvit-emu doesn't emulate SelectObjectContent yet.");
            }
            return unsupported(`${method} ${url.pathname}${url.search}`);
        },
        /** Everything stored, for the shell: each object's path as the app wrote it, under its installation. */
        list: () => [...objects].map(([key, object]) => ({ key: shown(key), installation: /^installations\/([^/]+)\//.exec(key)?.[1] ?? "", size: object.bytes.length, type: object.type, at: object.at })).sort((a, b) => (a.key < b.key ? -1 : 1)),
        /** Everything stored and every upload under way, as they're held. A copy of it is for `load`. */
        state: () => ({ objects, uploads }),
        /** Makes storage hold a copy of what `state` gave. */
        load(state) {
            // A copy of bytes is a Uint8Array, which has to be a Buffer again to be used as one.
            const buffer = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
            objects.clear();
            for (const [key, object] of state.objects)
                objects.set(key, { ...object, bytes: buffer(object.bytes) });
            uploads.clear();
            for (const [id, upload] of state.uploads)
                uploads.set(id, { ...upload, parts: new Map([...upload.parts].map(([number, part]) => [number, part && { ...part, bytes: buffer(part.bytes) }])) });
            world.changed("blob");
        },
        clear() {
            objects.clear();
            uploads.clear();
            world.changed("blob");
        },
    };
}
