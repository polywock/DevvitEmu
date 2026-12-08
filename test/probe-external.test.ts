import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { heldToReddit } from "./on-reddit.ts"

/**
 * The probe app naming an external endpoint, which Reddit has to enable for an app. On Reddit that's an upload of
 * its own (`node tools/record.ts --external`), with `server.externalEndpoints` in its devvit.json, and the external
 * suite runs alone. Here the same devvit.json is handed to the emulator, and the suite is run as the probe's post
 * runs one by hand.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const probe = path.join(here, "../probe")
type Report = { suite: string; answers: Record<string, string> }

// The probe's devvit.json as a recording uploads it.
const usual = JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8"))
const asking = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emu-probe-external-")), "devvit.json")
fs.writeFileSync(asking, JSON.stringify({ ...usual, server: { ...usual.server, externalEndpoints: { probe: { endpoint: "/external/probe" } } } }))

const emulator = await startEmulator({ root: probe, open: false, configFile: path.join(here, "fixtures/probe-external.config.ts"), devvitJson: asking })
after(() => emulator.close())
assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
;(globalThis as { probeGranted?: string }).probeGranted = "external"

const { report } = await emulator.emu.as().post<{ report: Report }>("/api/probe/run?suite=external")
if (process.env.EMU_SHOW_ANSWERS) console.log(JSON.stringify(report.answers, null, 1))
heldToReddit("external", report.answers)
