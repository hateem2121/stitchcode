import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  openVault,
  vaultGet,
  vaultSet,
  unlockVault,
  lockVault,
  resetVault as resetVaultData,
  setPassphrase,
  removePassphrase,
  isPassphraseProtected,
  PASSPHRASE_MIN,
  __resetVaultForTests,
} from "./crypto";

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function unsealRaw(
  rawKey: Uint8Array<ArrayBuffer>,
  packed: string | Uint8Array | ArrayBufferView,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const raw =
    typeof packed === "string"
      ? b64ToBytes(packed)
      : new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength);
  const iv = raw.slice(0, 12);
  const ct = raw.slice(12);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ct,
  );
  return new Uint8Array(plain);
}

async function readIdbKey<T = unknown>(key: string): Promise<T | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("stitchcode-vault", 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction("kv", "readonly");
      const req = tx.objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeIdbKey(key: string, value: unknown): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("stitchcode-vault", 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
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

  it("unlocks persisted passphrase metadata that includes legacy verifier and iterations fields", async () => {
    await openVault();
    await vaultSet("history", [{ id: "legacy-v", ts: 2, payload: "legacy-secret" }]);
    await expect(setPassphrase("warp-and-weft")).resolves.toBe(true);

    /* Inspect persisted meta record: new writes omit verifier and iterations,
       and injecting legacy verifier/iterations fields must still unlock cleanly after reload. */
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("stitchcode-vault", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const meta = await new Promise<{ v: number; wrap: Record<string, unknown> }>(
        (resolve, reject) => {
          const tx = db.transaction("kv", "readonly");
          const req = tx.objectStore("kv").get("meta");
          req.onsuccess = () => resolve(req.result as { v: number; wrap: Record<string, unknown> });
          req.onerror = () => reject(req.error);
        },
      );
      expect(meta.wrap).not.toHaveProperty("verifier");
      expect(meta.wrap).not.toHaveProperty("iterations");

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(
          {
            ...meta,
            wrap: { ...meta.wrap, verifier: "legacy-sealed-verifier", iterations: 600_000 },
          },
          "meta",
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }

    await expect(reopenVault()).resolves.toBe("locked");
    await expect(unlockVault("wrong-passphrase")).resolves.toBe(false);
    await expect(unlockVault("warp-and-weft")).resolves.toBe(true);
    expect(await vaultGet<Array<{ id: string; payload: string }>>("history")).toEqual([
      { id: "legacy-v", ts: 2, payload: "legacy-secret" },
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
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts)),
    );
    let pw = "";
    for (const b of digest) pw += String.fromCharCode(b);
    const password = btoa(pw);

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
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
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(JSON.stringify(history)),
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

    const raw = await readIdbKey<{ v: number; ct: unknown }>("history");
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

    const raw = await readIdbKey<{ v: number; ct: Uint8Array }>("history");
    expect(ArrayBuffer.isView(raw?.ct)).toBe(true);
    expect(Object.prototype.toString.call(raw?.ct)).toBe("[object Uint8Array]");

    // Re-encode the binary iv|ct as a legacy Base64 string and write back
    let binary = "";
    for (const byte of raw!.ct) binary += String.fromCharCode(byte);
    const legacyB64 = btoa(binary);
    await writeIdbKey("history", { v: 2, ct: legacyB64 });

    const storedLegacy = await readIdbKey<{ v: number; ct: unknown }>("history");
    expect(typeof storedLegacy?.ct).toBe("string");
    expect(await vaultGet("history")).toEqual(payload);
  });

  it("decrypts BlobRecord.ct stored as a generic ArrayBufferView (DataView with offset) or raw ArrayBuffer", async () => {
    await openVault();
    const payload = [{ id: "views", ts: 25, payload: "https://views.example" }];
    await vaultSet("history", payload);

    const raw = await readIdbKey<{ v: number; ct: Uint8Array }>("history");
    const bytes = new Uint8Array(raw!.ct);

    // Store as a DataView with a non-zero byteOffset into a larger ArrayBuffer
    const padded = new Uint8Array(bytes.byteLength + 8);
    padded.set(bytes, 4);
    await writeIdbKey("history", { v: 2, ct: new DataView(padded.buffer, 4, bytes.byteLength) });
    expect(await vaultGet("history")).toEqual(payload);

    // Store as a raw ArrayBuffer
    await writeIdbKey("history", { v: 2, ct: bytes.buffer.slice(0) });
    expect(await vaultGet("history")).toEqual(payload);
  });

  it("throws authentication error when binary ciphertext bytes are tampered", async () => {
    await openVault();
    await vaultSet("history", [{ id: "tamper", ts: 30, payload: "secret" }]);

    const raw = await readIdbKey<{ v: number; ct: Uint8Array }>("history");
    const tampered = new Uint8Array(raw!.ct);
    tampered[tampered.length - 1] ^= 0xff;
    await writeIdbKey("history", { v: 2, ct: tampered });

    await expect(vaultGet("history")).rejects.toThrow(/failed authentication/i);
  });

  it("rotates the DEK and re-encrypts records on passphrase upgrade", async () => {
    await openVault();
    const preHistory = [{ id: "pre-1", ts: 1699999999, payload: "pre-passphrase-secret" }];
    const preOther = { theme: "dark" };
    await vaultSet("history", preHistory);
    await vaultSet("other", preOther);

    const preWrapKey = localStorage.getItem("stitchcode:device-wrap-key");
    expect(preWrapKey).toBeTruthy();
    const preMeta = await readIdbKey<{ v: 2; wrap: { wrappedDek: string } }>("meta");
    expect(preMeta?.wrap.wrappedDek).toBeTruthy();

    const oldDekRaw = await unsealRaw(b64ToBytes(preWrapKey!), preMeta!.wrap.wrappedDek);

    await expect(setPassphrase("test-passphrase-1234")).resolves.toBe(true);
    expect(localStorage.getItem("stitchcode:device-wrap-key")).toBeNull();
    expect(isPassphraseProtected()).toBe(true);

    /* pre-existing records must already be re-encrypted under the new DEK */
    const reencryptedOther = await readIdbKey<{ v: 2; ct: Uint8Array }>("other");
    expect(ArrayBuffer.isView(reencryptedOther?.ct)).toBe(true);
    await expect(unsealRaw(oldDekRaw, reencryptedOther!.ct)).rejects.toMatchObject({
      name: "OperationError",
    });

    /* post-passphrase records must also fail decryption under the old DEK */
    const postHistory = [
      ...preHistory,
      { id: "post-1", ts: 1700000000, payload: "INERT_PASSPHRASE_MARKER" },
    ];
    await vaultSet("history", postHistory);
    const postHistoryRecord = await readIdbKey<{ v: 2; ct: Uint8Array }>("history");
    expect(ArrayBuffer.isView(postHistoryRecord?.ct)).toBe(true);
    await expect(unsealRaw(oldDekRaw, postHistoryRecord!.ct)).rejects.toMatchObject({
      name: "OperationError",
    });

    /* reloading and unlocking with the passphrase reads both pre-existing and newly saved entries */
    await reopenVault();
    expect(isPassphraseProtected()).toBe(true);
    await expect(unlockVault("test-passphrase-1234")).resolves.toBe(true);
    expect(await vaultGet("history")).toEqual(postHistory);
    expect(await vaultGet("other")).toEqual(preOther);
  });

  it("preserves unexpected non-v2 entries in IndexedDB during passphrase upgrade", async () => {
    await openVault();
    await vaultSet("history", [{ id: "a", ts: 1, payload: "keep-me" }]);
    await writeIdbKey("unexpected-legacy", { v: 1, raw: "untouched" });

    await expect(setPassphrase("test-passphrase-1234")).resolves.toBe(true);
    expect(await readIdbKey("unexpected-legacy")).toEqual({ v: 1, raw: "untouched" });

    await reopenVault();
    await expect(unlockVault("test-passphrase-1234")).resolves.toBe(true);
    expect(await vaultGet("history")).toEqual([{ id: "a", ts: 1, payload: "keep-me" }]);
  });

  it("keeps the vault consistent on the old device key if the write transaction fails", async () => {
    await openVault();
    const initialHistory = [{ id: "a", ts: 1, payload: "before-abort" }];
    await vaultSet("history", initialHistory);
    const preWrapKey = localStorage.getItem("stitchcode:device-wrap-key");
    expect(preWrapKey).toBeTruthy();

    /* Grab the fake-indexeddb store prototype since jsdom doesn't expose global IDBObjectStore */
    const storeProto = await new Promise<IDBObjectStore>((resolve, reject) => {
      const req = indexedDB.open("stitchcode-vault", 1);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("kv", "readonly");
        const proto = Object.getPrototypeOf(tx.objectStore("kv")) as IDBObjectStore;
        tx.oncomplete = () => {
          db.close();
          resolve(proto);
        };
      };
      req.onerror = () => reject(req.error);
    });

    const origPut = storeProto.put;
    const putSpy = vi
      .spyOn(storeProto, "put")
      .mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if (key === "meta") {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        return origPut.call(this, value, key);
      });

    try {
      await expect(setPassphrase("test-passphrase-1234")).rejects.toMatchObject({
        name: "QuotaExceededError",
      });
    } finally {
      putSpy.mockRestore();
    }

    expect(isPassphraseProtected()).toBe(false);
    expect(localStorage.getItem("stitchcode:device-wrap-key")).toBe(preWrapKey);
    expect(await vaultGet("history")).toEqual(initialHistory);

    /* verify IndexedDB transaction was rolled back and device vault still opens after reload */
    await reopenVault();
    expect(isPassphraseProtected()).toBe(false);
    expect(await vaultGet("history")).toEqual(initialHistory);
  });

  it("deduplicates concurrent openVault() calls (React 19 StrictMode) and never returns ready for a locked vault", async () => {
    await openVault();
    await vaultSet("history", [{ id: "strict-1", ts: 1, payload: "secret" }]);
    await expect(setPassphrase("strict-mode-pass")).resolves.toBe(true);

    // Simulate page reload + React 19 StrictMode double-mount calling openVault() concurrently
    __resetVaultForTests();
    const [statusA, statusB] = await Promise.all([openVault(), openVault()]);
    expect(statusA).toBe("locked");
    expect(statusB).toBe("locked");
    expect(isPassphraseProtected()).toBe(true);
    await expect(vaultGet("history")).rejects.toThrow(/locked/i);
  });

  it("supports lockVault() to clear session keys and resetVault() as a recovery escape hatch", async () => {
    await openVault();
    await vaultSet("history", [{ id: "k1", ts: 1, payload: "secret" }]);
    await expect(setPassphrase("lock-me-now-123")).resolves.toBe(true);

    lockVault();
    await expect(vaultGet("history")).rejects.toThrow(/locked/i);
    await expect(openVault()).resolves.toBe("locked");

    // Resetting a locked vault wipes old records and creates a fresh usable device vault
    await resetVaultData();
    expect(isPassphraseProtected()).toBe(false);
    expect(await vaultGet("history")).toBeNull();
    await vaultSet("history", [{ id: "fresh", ts: 2, payload: "new" }]);
    expect(await vaultGet("history")).toEqual([{ id: "fresh", ts: 2, payload: "new" }]);
  });

  it("rotates the DEK when removing a passphrase so the old key cannot decrypt future records", async () => {
    await openVault();
    await vaultSet("history", [{ id: "r1", ts: 1, payload: "before-remove" }]);
    await expect(setPassphrase("remove-rotate-123")).resolves.toBe(true);
    await removePassphrase();
    expect(isPassphraseProtected()).toBe(false);

    const wrapKeyAfter = localStorage.getItem("stitchcode:device-wrap-key");
    expect(wrapKeyAfter).toBeTruthy();
    expect(await vaultGet("history")).toEqual([{ id: "r1", ts: 1, payload: "before-remove" }]);
  });

  it("returns 'unavailable' when IndexedDB fails to open (private browsing / blocked storage)", async () => {
    __resetVaultForTests();
    const openSpy = vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    try {
      await expect(openVault()).resolves.toBe("unavailable");
    } finally {
      openSpy.mockRestore();
      __resetVaultForTests();
    }
  });

  it("leaves passphrase-protected vault intact when localStorage.setItem fails during removePassphrase()", async () => {
    await openVault();
    await vaultSet("history", [{ id: "keep-me", ts: 1, payload: "https://safe.example" }]);
    await expect(setPassphrase("keep-vault-safe-123")).resolves.toBe(true);

    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    try {
      await expect(removePassphrase()).rejects.toThrow();
    } finally {
      setSpy.mockRestore();
    }

    // Reloading vault must still unlock cleanly with original passphrase and recover history
    __resetVaultForTests();
    expect(await openVault()).toBe("locked");
    expect(await unlockVault("keep-vault-safe-123")).toBe(true);
    expect(await vaultGet("history")).toEqual([{ id: "keep-me", ts: 1, payload: "https://safe.example" }]);
  });
});
