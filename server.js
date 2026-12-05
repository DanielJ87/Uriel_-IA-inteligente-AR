import express from "express";
import { GoogleGenAI } from "@google/genai";
import path from "node:path";

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

app.get("/", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "index.html"));
});

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "URIEL IA",
    version: "2.2.0",
    aiConfigured: Boolean(GEMINI_API_KEY),
    date: new Date().toISOString()
  });
});

app.get("/api/capabilities", (_req, res) => {
  res.json({
    chat: { status: GEMINI_API_KEY ? "ready_if_key_valid" : "needs_api_key" },
    images: { status: "experimental_model_access_required" },
    stickers: { status: "experimental_model_access_required" },
    music: { status: "not_enabled" },
    video: { status: "not_enabled" },
    voice: { status: "browser_speech_if_supported" },
    history: { status: "saved_in_this_browser_only" }
  });
});

app.get("/api/date", (_req, res) => {
  const now = new Date();
  res.json({
    iso: now.toISOString(),
    date: new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Cordoba",
      dateStyle: "full"
    }).format(now),
    time: new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Cordoba",
      timeStyle: "medium"
    }).format(now)
  });
});

function getAI(res) {
  if (!GEMINI_API_KEY) {
    res.status(503).json({ error: "Falta configurar GEMINI_API_KEY en Render." });
    return null;
  }
  return new GoogleGenAI({ apiKey: GEMINI_API_KEY });
}

app.post("/api/chat", async (req, res) => {
  try {
    const ai = getAI(res);
    if (!ai) return;

    const incoming = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const contents = incoming
      .filter((m) => m && ["user", "assistant", "model"].includes(m.role))
      .slice(-20)
      .map((m) => ({
        role: m.role === "assistant" || m.role === "model" ? "model" : "user",
        parts: [{ text: String(m.content ?? "").trim().slice(0, 8000) }]
      }))
      .filter((m) => m.parts[0].text.length > 0);

    if (!contents.length || contents[contents.length - 1].role !== "user") {
      return res.status(400).json({ error: "Escribí un mensaje para conversar con URIEL." });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents
    });

    const reply = response.text?.trim();
    if (!reply) {
      return res.status(502).json({ error: "Gemini no devolvió texto. Intentá nuevamente." });
    }
    return res.json({ reply });
  } catch (error) {
    console.error("Error en /api/chat:", error);
    return res.status(502).json({
      error: error?.message || "No se pudo conectar con Gemini. Revisá la clave y los registros de Render."
    });
  }
});

// Imágenes y stickers requieren acceso habilitado al modelo y a Interactions API.
async function generateImage(prompt, sticker = false) {
  const modelPrompt = sticker
    ? "Creá un sticker original, sujeto centrado, contorno blanco grueso, sin texto salvo que se solicite. " + prompt
    : "Creá una imagen original de alta calidad basada en esta descripción: " + prompt;

  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY
    },
    body: JSON.stringify({
      model: "gemini-nano-banana-2.1",
      input: modelPrompt,
      response_format: {
        type: "image",
        mime_type: "image/jpeg",
        aspect_ratio: "1:1",
        image_size: "1K"
      }
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Google API respondió HTTP ${response.status}.`);
  }

  let image = data.output_image;
  if (!image?.data) {
    for (const step of [...(data.steps || [])].reverse()) {
      if (step.type !== "model_output") continue;
      image = (step.content || []).find((item) => item.type === "image" && item.data);
      if (image?.data) break;
    }
  }
  if (!image?.data) throw new Error("El modelo no devolvió una imagen. Verificá el acceso al modelo y la cuota.");
  return { image: image.data, mimeType: image.mime_type || "image/jpeg" };
}

async function imageRoute(req, res, sticker) {
  if (!GEMINI_API_KEY) {
    return res.status(503).json({ error: "Falta configurar GEMINI_API_KEY en Render." });
  }
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim().slice(0, 1500) : "";
  if (!prompt) return res.status(400).json({ error: "Escribí una descripción antes de generar." });

  try {
    const result = await generateImage(prompt, sticker);
    return res.json({ ...result, prompt });
  } catch (error) {
    console.error("Error de generación de imagen:", error);
    return res.status(502).json({ error: error?.message || "No se pudo generar la imagen." });
  }
}

app.post("/api/generate-image", (req, res) => imageRoute(req, res, false));
app.post("/api/generate-sticker", (req, res) => imageRoute(req, res, true));

app.post("/api/generate-music", (_req, res) => {
  res.status(501).json({
    error: "La generación de música todavía no está conectada. El chat y las voces del navegador funcionan por separado."
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`URIEL IA escuchando en el puerto ${PORT}`);
});
  
  
