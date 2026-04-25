import { readFile } from "node:fs/promises"
import path from "node:path"

export const runtime = "nodejs"

export async function GET() {
  try {
    const htmlPath = path.join(process.cwd(), "public", "nebula", "nebula.html")
    const html = await readFile(htmlPath, "utf-8")

    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
    })
  } catch (error) {
    console.error("Failed to load /app HTML:", error)

    return new Response("Failed to load app page", {
      status: 500,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    })
  }
}
