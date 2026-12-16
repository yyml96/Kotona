import { createServer } from 'node:http'
import { createApp } from './app.ts'
import { attachRealtime } from './realtime.ts'

const port = Number(process.env.PORT ?? 3000)
const app = createApp()
// Express and Socket.IO share one HTTP server, so they share one port.
const server = createServer(app)
attachRealtime(server, app)
server.listen(port, () => {
  console.log(`Kotona API listening on http://localhost:${port}`)
})
