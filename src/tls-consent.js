import { createInterface } from "node:readline/promises"

import { saveConfig } from "./config.js"
import { DavClient } from "./dav.js"

export function isExpiredCertificateError(error) {
  const seen = new Set()
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error)
    if (error.code === "CERT_HAS_EXPIRED" || /certificate has expired/i.test(error.message ?? "")) return true
    error = error.cause
  }
  return false
}

/** Check the configured endpoint before a command can make any changes. */
export async function allowExpiredCertificate(config, dependencies = {}) {
  if (config.allowInsecureTls || new URL(config.serverUrl).protocol !== "https:") return config
  const probe = dependencies.probe ?? (async (candidate) => {
    await new DavClient({ ...candidate, rootFolder: "/" }).list("/")
  })

  try {
    await probe(config)
    return config
  } catch (error) {
    if (!isExpiredCertificateError(error)) return config
    if (!dependencies.confirm && (!process.stdin.isTTY || !process.stdout.isTTY)) {
      throw new Error("DAV certificate has expired. Run fcks in an interactive terminal to approve the unsafe connection, or renew the certificate.")
    }
  }

  const confirmed = await (dependencies.confirm ?? confirmUnsafeConnection)(new URL(config.serverUrl).host)
  if (!confirmed) throw new Error("Unsafe DAV connection declined; no files were changed.")
  const approved = { ...config, allowInsecureTls: true }
  await probe(approved)
  await (dependencies.persist ?? saveConfig)(approved)
  return approved
}

async function confirmUnsafeConnection(host) {
  const interface_ = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await interface_.question(`Certificate expired for ${host}. Continue with unsafe connection? (y/N) `)).trim().toLowerCase()
    return answer === "y" || answer === "yes"
  } finally {
    interface_.close()
  }
}
