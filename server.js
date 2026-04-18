import express from "express";
import cors from "cors";
import { GameDig } from "gamedig";

const app = express();
const PORT = process.env.PORT || 3001;

// --- CORS ---------------------------------------------------------------
// Em produção, defina ALLOWED_ORIGINS="https://seusite.lovable.app,https://outro.com"
const allowed = (process.env.ALLOWED_ORIGINS || "*")
  .split(",")
  .map((s) => s.trim());

app.use(
  cors({
    origin: allowed.includes("*") ? true : allowed,
  })
);
app.use(express.json());

// --- Cache simples em memória (10s) -------------------------------------
const cache = new Map(); // key -> { ts, data }
const TTL_MS = 10_000;

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}
function cacheSet(key, data) {
  cache.set(key, { ts: Date.now(), data });
}

// --- Validação simples de IP/porta --------------------------------------
function validate(ip, port) {
  if (!ip || typeof ip !== "string") return "ip ausente";
  if (ip.length > 253) return "ip muito longo";
  // Aceita IPv4 ou hostname básico
  const ok = /^[a-zA-Z0-9.\-]+$/.test(ip);
  if (!ok) return "ip inválido";
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) return "porta inválida";
  return null;
}

// --- Endpoints ----------------------------------------------------------
app.get("/", (_req, res) => {
  res.json({
    name: "DEX MART SAMP API",
    usage: "GET /server?ip=<host>&port=<porta>",
    health: "/health",
  });
});

app.get("/health", (_req, res) => res.json({ ok: true, ts: Date.now() }));

app.get("/server", async (req, res) => {
  const ip = String(req.query.ip || "");
  const port = Number(req.query.port || 7777);

  const err = validate(ip, port);
  if (err) return res.status(400).json({ error: err });

  const key = `${ip}:${port}`;
  const cached = cacheGet(key);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    // gamedig suporta SAMP nativamente. SAMP Mobile usa o mesmo protocolo.
    const state = await GameDig.query({
      type: "samp",
      host: ip,
      port,
      socketTimeout: 4000,
      attemptTimeout: 6000,
      maxAttempts: 1,
    });

    const players = (state.players || []).map((p, i) => ({
      id: i + 1,
      name: p.name ?? `Player_${i + 1}`,
      score: Number(p.raw?.score ?? 0),
      ping: Number(p.raw?.ping ?? 0),
    }));

    const payload = {
      online: true,
      ip,
      port,
      hostname: state.name || `${ip}:${port}`,
      gamemode: state.raw?.gamemode || "Unknown",
      language: state.raw?.language || "Unknown",
      mapName: state.map || "San Andreas",
      players: state.numplayers ?? players.length,
      maxPlayers: state.maxplayers ?? 0,
      ping: state.ping ?? 0,
      passworded: Boolean(state.password),
      version: state.raw?.version || "0.3.7",
      playerList: players,
      fetchedAt: new Date().toISOString(),
      source: "live",
    };

    cacheSet(key, payload);
    res.json(payload);
  } catch (e) {
    const payload = {
      online: false,
      ip,
      port,
      hostname: `${ip}:${port}`,
      gamemode: "",
      language: "",
      mapName: "",
      players: 0,
      maxPlayers: 0,
      ping: 0,
      passworded: false,
      version: "",
      playerList: [],
      fetchedAt: new Date().toISOString(),
      source: "live",
      error: e?.message || "query failed",
    };
    res.status(200).json(payload); // 200 com online:false — frontend trata
  }
});

app.listen(PORT, () => {
  console.log(`[DEX MART API] ouvindo em http://localhost:${PORT}`);
});
