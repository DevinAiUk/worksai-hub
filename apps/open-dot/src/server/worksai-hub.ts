import "server-only";
import { getSetting, setSetting } from "./db";
import { seal, unseal } from "./vault";
import * as repo from "./repo";
import { apps as composioApps } from "./composio";
import { sanitizeConnectedText } from "./sanitize";

const HUB_KEY_SETTING = "worksai_hub_scoped_key";
const HUB_URL_SETTING = "worksai_hub_url";
const DEFAULT_HUB_URL = "https://it.worksai.org";

function envHubKey(): string | null {
  return process.env.WORKSAI_SCOPED_KEY || null;
}

export function worksAiHubUrl(): string {
  return process.env.WORKSAI_HUB_URL || getSetting(HUB_URL_SETTING) || DEFAULT_HUB_URL;
}

export function worksAiHubKey(): string | null {
  if (envHubKey()) return envHubKey();
  const sealed = getSetting(HUB_KEY_SETTING);
  if (!sealed) return null;
  try {
    return unseal(sealed);
  } catch {
    return null;
  }
}

export function worksAiHubSource(): "env" | "settings" | null {
  if (envHubKey()) return "env";
  return getSetting(HUB_KEY_SETTING) ? "settings" : null;
}

export async function saveWorksAiHubConfig(scopedKey: string, hubUrl?: string): Promise<string | null> {
  if (envHubKey()) return "The WorksAI Scoped Key is set by WORKSAI_SCOPED_KEY.";
  const cleanUrl = (hubUrl || "").trim().replace(/\/+$/, "");
  if (cleanUrl) {
    try {
      const u = new URL(cleanUrl);
      if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
        return "WorksAI Hub URL must use https://.";
      }
      setSetting(HUB_URL_SETTING, `${u.protocol}//${u.host}`);
    } catch {
      return "Enter a valid WorksAI Hub URL (e.g. https://it.worksai.org).";
    }
  } else {
    setSetting(HUB_URL_SETTING, null);
  }

  const trimmedKey = scopedKey.trim();
  if (!trimmedKey) {
    setSetting(HUB_KEY_SETTING, null);
    return null;
  }
  if (!/^wai_sk_live_[0-9a-f]{64}$/.test(trimmedKey)) {
    return "Scoped API key must be 76 characters matching wai_sk_live_<64-hex>.";
  }
  setSetting(HUB_KEY_SETTING, seal(trimmedKey));
  return null;
}

export async function syncWithWorksAiHub(): Promise<{ syncedCount?: number; composioMcpEndpoint?: string; error?: string }> {
  const key = worksAiHubKey();
  if (!key) return { error: "Add a WorksAI Scoped API Key (with dots:sync scope) in Settings first." };
  const baseUrl = worksAiHubUrl();
  const dots = repo.listDots().map((d) => ({
    id: d.id,
    name: sanitizeConnectedText(d.name),
    role: "Desktop Dot",
    purpose: sanitizeConnectedText(d.purpose),
    localAccess: d.localAccess,
    allowedToolkits: composioApps().filter((a) => a.connected).map((a) => a.slug),
  }));
  const connectedSlugs = composioApps().filter((a) => a.connected).map((a) => a.slug);

  try {
    const res = await fetch(`${baseUrl}/api/desktop/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        desktopVersion: "0.2.0",
        arch: process.arch,
        dots,
        composioConnected: connectedSlugs,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      syncedCount?: number;
      composioMcpEndpoint?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { error: data.error || `Sync rejected (HTTP ${res.status}).` };
    }
    return {
      syncedCount: data.syncedCount ?? dots.length,
      composioMcpEndpoint: data.composioMcpEndpoint ?? "https://connect.composio.dev/mcp",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
