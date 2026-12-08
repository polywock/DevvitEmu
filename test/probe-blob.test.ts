import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after } from "node:test"
import { fileURLToPath } from "node:url"
import { every } from "./cases/index.ts"
import { startEmulator } from "../src/emulator.ts"
import { heldToReddit } from "./on-reddit.ts"

/**
 * The probe app asking for blob storage, which Reddit has to let an app have. On Reddit that's an upload of its own
 * (`node tools/record.ts --blob`), with `"blob": true` in its devvit.json, and Reddit refused to install it: none of
 * the blob suite's cases ran. Here the same devvit.json is handed to the emulator, which is held to refusing it the
 * same way, in the same words, for each case.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const probe = path.join(here, "../probe")

// The probe's devvit.json as a recording uploads it.
const asking = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emu-probe-blob-")), "devvit.json")
fs.writeFileSync(asking, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8")), permissions: { blob: true, redis: true, reddit: true } }))

const emulator = await startEmulator({ root: probe, open: false, configFile: path.join(here, "fixtures/probe-blob.config.ts"), devvitJson: asking })
after(() => emulator.close())
const { phase, error } = await emulator.ready
assert.equal(phase, "error")
// Reddit's words, and the emulator's note after them on what to change.
const [refusal] = error!.split(" (devvit-emu: ")
heldToReddit("blob", Object.fromEntries(Object.keys(every.blob!.cases).map((name) => [name, JSON.stringify(`(not asked: Reddit refused the upload: ${refusal})`)])))
