// The shell: the page the emulator shows. A Reddit to look at, the stage, with the app's pages running in it, and
// beside it the tools for looking into the app, the dock.
// The shell's own face, built in with it, so it's the same offline and asks nothing of anyone else's server.
import "@fontsource-variable/open-sans"
import "./index.css"
import { createRoot } from "react-dom/client"
import { start } from "./actions"
import { hostPages } from "./host"
import { ShellPage } from "./shell"

start()
hostPages()
// Not in StrictMode, which draws everything twice while it's being worked on: an app's page drawn twice is loaded twice.
createRoot(document.getElementById("root")!).render(<ShellPage />)
