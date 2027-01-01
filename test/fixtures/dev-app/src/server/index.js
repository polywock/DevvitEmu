import { createServer, getServerPort } from "@devvit/web/server"

// Nothing is asked of it: the fixture is about its page.
createServer((_req, res) => res.writeHead(404).end()).listen(getServerPort())
