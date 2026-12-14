import { createApp } from './app.ts'

const port = Number(process.env.PORT ?? 3000)
createApp().listen(port, () => {
  console.log(`Kotona API listening on http://localhost:${port}`)
})
