import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  openVault,
  vaultGet,
  vaultSet,
  unlockVault,
  setPassphrase,
  removePassphrase,
  isPassphraseProtected,
  PASSPHRASE_MIN,
  __resetVaultForTests,
} from "./crypto";

function rawIdbGet<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("stitchcode-vault", 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("kv", "readonly");
      const getReq = tx.objectStore("kv").get(key);
      getReq.onsuccess = () => {
        const res = getReq.result as T | undefined;
        db.close();
        resolve(res);
      };
      getReq.onerror = () => {
        db.close();
        reject(getReq.error);
      };
    };
    req.onerror = () => reject(req.error);
  });
}

function rawIdbPut(key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("stitchcode-vault", 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
    req.onerror = () => reject(req.error);
  });
}

/** Fresh vault (and fresh session) for every test. */
async function resetVault(): Promise<void> {
  __resetVaultForTests();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase("stitchcode-vault");
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/** Simulate a new session (page reload): session state dropped, vault re-opened. */
async function reopenVault(): Promise<ReturnType<typeof openVault>> {
  __resetVaultForTests();
  return openVault();
}

beforeEach(async () => {
  localStorage.clear();
  await resetVault();
});

describe("crypto vault v2", () => {
  it("creates a device vault on first open and round-trips values", async () => {
    await expect(openVault()).resolves.toBe("ready");
    const data = [{ id: "a", ts: 1, payload: "https://stitchcode.run" }];
    await vaultSet("history", data);
    expect(await vaultGet<typeof data>("history")).toEqual(data);
    expect(await vaultGet("nothing-here")).toBeNull();
  });

  it("device tier survives a session restart with no user action", async () => {
    await openVault();
    await vaultSet("history", [{ id: "a", ts: 1, payload: "x" }]);
    await reopenVault();
    expect(await vaultGet<Array<{ id: string }>>("history")).toEqual([
      { id: "a", ts: 1, payload: "x" },
    ]);
  });

  it("enforces the passphrase minimum length", async () => {
    await openVault();
    expect(PASSPHRASE_MIN).toBeGreaterThanOrEqual(8);
    await expect(setPassphrase("short")).resolves.toBe(false);
    expect(isPassphraseProtected()).toBe(false);
  });

  it("passphrase tier: locks on reload, rejects wrong pass, unlocks with right one", async () => {
    await openVault();
    await vaultSet("history", [{ id: "a", ts: 1, payload: "secret-wifi" }]);
    await expect(setPassphrase("warp-and-weft")).resolves.toBe(true);
    expect(isPassphraseProtected()).toBe(true);

    /* reload: session state gone, data must be locked away */
    await reopenVault();
    expect(isPassphraseProtected()).toBe(true);
    await expect(vaultGet("history")).rejects.toThrow(/locked/i);
    await expect(unlockVault("wrong-passphrase")).resolves.toBe(false);
    await expect(unlockVault("warp-and-weft")).resolves.toBe(true);
    expect(await vaultGet<Array<{ payload: string }>>("history")).toEqual([
      { id: "a", ts: 1, payload: "secret-wifi" },
    ]);
  });

  it("removing the passphrase returns to the device tier", async () => {
    await openVault();
    await setPassphrase("warp-and-weft");
    await removePassphrase();
    await reopenVault();
    expect(isPassphraseProtected()).toBe(false);
    /* device tier: opens with no interaction */
    await expect(vaultGet("history")).resolves.toBeNull();
  });

  it("migrates a v0 plaintext history list into the vault", async () => {
    localStorage.setItem(
      "stitchcode:history",
      JSON.stringify([{ id: "old", ts: 42, payload: "https://legacy.example" }]),
    );
    await openVault();
    expect(localStorage.getItem("stitchcode:history")).toBeNull();
    expect(await vaultGet<Array<{ id: string }>>("history")).toEqual([
      { id: "old", ts: 42, payload: "https://legacy.example" },
    ]);
  });

  it("migrates a v1 fingerprint-encrypted blob (reproduces the v1 format)", async () => {
    /* v1: PBKDF2(password = b64(SHA-256(fingerprint)), salt, 350k) → AES-GCM,
       blob = b64(salt16 | iv12 | ct) under localStorage "__enc:stitchcode:history" */
    const parts = [
      navigator.userAgent,
      navigator.language,
      String(screen?.colorDepth ?? 24),
      String(new Date().getTimezoneOffset()),
      location.hostname,
    ].join("|");
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(parts) as unknown as ArrayBuffer,
      ),
    );
    let pw = "";
    for (const b of digest) pw += String.fromCharCode(b);
    const password = btoa(pw);

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password) as unknown as ArrayBuffer,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: salt as unknown as ArrayBuffer,
        iterations: 350_000,
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const history = [{ id: "v1", ts: 7, payload: "https://v1.example" }];
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv as unknown as ArrayBuffer },
        key,
        new TextEncoder().encode(JSON.stringify(history)) as unknown as ArrayBuffer,
      ),
    );
    const blob = new Uint8Array(16 + 12 + ct.length);
    blob.set(salt, 0);
    blob.set(iv, 16);
    blob.set(ct, 28);
    let b64 = "";
    for (const x of blob) b64 += String.fromCharCode(x);
    localStorage.setItem("__enc:stitchcode:history", btoa(b64));

    await openVault();
    expect(localStorage.getItem("__enc:stitchcode:history")).toBeNull();
    expect(await vaultGet<Array<{ id: string }>>("history")).toEqual(history);
  });

  it("starts fresh when a v1 blob is unreadable (fingerprint changed)", async () => {
    localStorage.setItem("__enc:stitchcode:history", "not-valid-base64!!!");
    await openVault();
    expect(await vaultGet("history")).toBeNull();
    expect(localStorage.getItem("__enc:stitchcode:history")).toBeNull();
  });

  it("reuses a single IndexedDB connection across vault operations", async () => {
    const openSpy = vi.spyOn(indexedDB, "open");
    try {
      await openVault();
      await vaultSet("history", [{ id: "1", ts: 1, payload: "a" }]);
      await vaultGet("history");
      await vaultSet("history", [{ id: "2", ts: 2, payload: "b" }]);
      await vaultGet("history");
      expect(openSpy).toHaveBeenCalledTimes(1);
    } finally {
      openSpy.mockRestore();
    }
  });

  it("recovers cleanly when the cached IndexedDB connection fires onclose", async () => {
    let openedDb: IDBDatabase | null = null;
    const origOpen = indexedDB.open.bind(indexedDB);
    const openSpy = vi.spyOn(indexedDB, "open").mockImplementation((...args) => {
      const req = origOpen(...args);
      req.addEventListener("success", () => {
        openedDb = req.result;
      });
      return req;
    });
    try {
      await openVault();
      await vaultSet("history", [{ id: "before-close", ts: 1, payload: "ok" }]);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openedDb).not.toBeNull();

      // Simulate unexpected database close
      const db = openedDb as unknown as IDBDatabase;
      db.close();
      db.onclose?.(new Event("close"));

      // Next operation must reopen cleanly and succeed
      expect(await vaultGet<Array<{ id: string }>>("history")).toEqual([
        { id: "before-close", ts: 1, payload: "ok" },
      ]);
      expect(openSpy).toHaveBeenCalledTimes(2);
    } finally {
      openSpy.mockRestore();
    }
  });

  it("closes and reopens cleanly on onversionchange (e.g. deleteDatabase)", async () => {
    const openSpy = vi.spyOn(indexedDB, "open");
    try {
      await openVault();
      await vaultSet("history", [{ id: "v", ts: 1, payload: "ok" }]);
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Deleting the database while the singleton handle is open triggers onversionchange;
      // the handler must close the cached handle so deleteDatabase completes without hanging.
      const deleted = await new Promise<string>((resolve) => {
        const req = indexedDB.deleteDatabase("stitchcode-vault");
        req.onsuccess = () => resolve("success");
        req.onerror = () => resolve("error");
        req.onblocked = () => resolve("blocked");
      });
      expect(deleted).toBe("success");

      // Next operation reopens a fresh handle without throwing
      expect(await vaultGet("history")).toBeNull();
      expect(openSpy).toHaveBeenCalledTimes(2);
    } finally {
      openSpy.mockRestore();
    }
  });

  it("stores encrypted BlobRecord.ct natively as Uint8Array", async () => {
    await openVault();
    const payload = [{ id: "bin", ts: 10, payload: "https://binary.example" }];
    await vaultSet("history", payload);

    const raw = await rawIdbGet<{ v: number; ct: unknown }>("history");
    expect(raw?.v).toBe(2);
    expect(ArrayBuffer.isView(raw?.ct)).toBe(true);
    expect(Object.prototype.toString.call(raw?.ct)).toBe("[object Uint8Array]");
    expect((raw?.ct as Uint8Array).byteLength).toBeGreaterThan(12);
    expect(await vaultGet("history")).toEqual(payload);
  });

  it("decrypts legacy Base64-encoded BlobRecord.ct strings", async () => {
    await openVault();
    const payload = [{ id: "b64", ts: 20, payload: "https://legacy-b64.example" }];
    await vaultSet("history", payload);

    const raw = await rawIdbGet<{ v: number; ct: Uint8Array }>("history");
    expect(ArrayBuffer.isView(raw?.ct)).toBe(true);
    expect(Object.prototype.toString.call(raw?.ct)).toBe("[object Uint8Array]");

    // Re-encode the binary iv|ct as a legacy Base64 string and write back
    let binary = "";
    for (const byte of raw!.ct) binary += String.fromCharCode(byte);
    const legacyB64 = btoa(binary);
    await rawIdbPut("history", { v: 2, ct: legacyB64 });

    const storedLegacy = await rawIdbGet<{ v: number; ct: unknown }>("history");
    expect(typeof storedLegacy?.ct).toBe("string");
    expect(await vaultGet("history")).toEqual(payload);
  });

  it("throws authentication error when binary ciphertext bytes are tampered", async () => {
    await openVault();
    await vaultSet("history", [{ id: "tamper", ts: 30, payload: "secret" }]);

    const raw = await rawIdbGet<{ v: number; ct: Uint8Array }>("history");
    const tampered = new Uint8Array(raw!.ct);
    tampered[tampered.length - 1] ^= 0xff;
    await rawIdbPut("history", { v: 2, ct: tampered });

    await expect(vaultGet("history")).rejects.toThrow(/failed authentication/i);
  });
});
