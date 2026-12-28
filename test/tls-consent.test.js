import { expect, test } from "bun:test"

import { allowExpiredCertificate } from "../src/tls-consent.js"

const config = {
  serverUrl: "https://dav.example.com/remote.php/dav",
  username: "user",
  password: "secret",
  localFolder: "/local",
  rootFolder: "/remote",
  allowInsecureTls: false,
}

function expired() {
  return new Error("fetch failed", { cause: Object.assign(new Error("certificate has expired"), { code: "CERT_HAS_EXPIRED" }) })
}

test("an approved expired certificate is retried and saved for future commands", async () => {
  const attempts = []
  const saved = []
  const result = await allowExpiredCertificate(config, {
    probe: async (candidate) => {
      attempts.push(candidate.allowInsecureTls)
      if (!candidate.allowInsecureTls) throw expired()
    },
    confirm: async (host) => {
      expect(host).toBe("dav.example.com")
      return true
    },
    persist: async (candidate) => saved.push(candidate),
  })

  expect(attempts).toEqual([false, true])
  expect(result.allowInsecureTls).toBe(true)
  expect(saved).toEqual([result])
})

test("declining an expired certificate stops before the command", async () => {
  let persisted = false
  await expect(allowExpiredCertificate(config, {
    probe: async () => { throw expired() },
    confirm: async () => false,
    persist: async () => { persisted = true },
  })).rejects.toThrow("declined")
  expect(persisted).toBe(false)
})

test("failed retry does not save the unsafe exception", async () => {
  let persisted = false
  await expect(allowExpiredCertificate(config, {
    probe: async (candidate) => {
      if (!candidate.allowInsecureTls) throw expired()
      throw new Error("DAV listing failed")
    },
    confirm: async () => true,
    persist: async () => { persisted = true },
  })).rejects.toThrow("DAV listing failed")
  expect(persisted).toBe(false)
})

test("unrelated connection errors do not request unsafe approval", async () => {
  let asked = false
  const result = await allowExpiredCertificate(config, {
    probe: async () => { throw Object.assign(new Error("Unauthorized"), { status: 401 }) },
    confirm: async () => { asked = true; return true },
  })
  expect(result).toBe(config)
  expect(asked).toBe(false)
})
