import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { heldToReddit } from "./on-reddit.ts"

/**
 * The probe app asking for less than it uses: no post and no menu, which have Devvit ask for Redis by itself, and only
 * the Reddit API asked for, as Automod Neo is published. On Reddit that's an upload of its own (`node tools/record.ts
 * --unasked`), and the unasked suite runs alone. Here the same devvit.json is handed to the emulator.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const probe = path.join(here, "../probe")
type Report = { suite: string; answers: Record<string, string> }

// The probe's devvit.json as a recording uploads it.
const { post: _post, menu: _menu, ...usual } = JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8"))
const asking = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emu-probe-unasked-")), "devvit.json")
fs.writeFileSync(asking, JSON.stringify({ ...usual, permissions: { reddit: true } }))

// Said before it starts, since what it's installed as decides whether there's a post to make.
;(globalThis as { probeGranted?: string }).probeGranted = "unasked"
const emulator = await startEmulator({ root: probe, open: false, configFile: path.join(here, "fixtures/probe-unasked.config.ts"), devvitJson: asking })
after(() => emulator.close())
assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })

const { report } = await emulator.emu.as().post<{ report: Report }>("/api/probe/run?suite=unasked")
if (process.env.EMU_SHOW_ANSWERS) console.log(JSON.stringify(report.answers, null, 1))
heldToReddit("unasked", report.answers)
