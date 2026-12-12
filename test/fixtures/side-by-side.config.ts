import app from "./app.config.ts"

// The fixture app, for emulators started at once. Each is held here until the moment the test names, so that they
// all look for ports together, as a project's test files starting theirs can.
const at = Number(process.env.EMU_START_AT)
if (at > Date.now()) await new Promise((resolve) => setTimeout(resolve, at - Date.now()))

export default { ...app, port: 5980 }
