import crypto from "node:crypto";
import type { User } from "../types.ts";

export class Sec {
  static unlockUmk(user: Pick<User, "password_hash" | "umk">, password: string) {
    const kek = crypto
      .scryptSync(password, user.password_hash, 32)
      .toString("base64");
    return Sec.decrypt(kek, user.umk);
  }

  static encrypt(key64: string, plaintext: string) {
    const key = Buffer.from(key64, "base64");
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);

    const tag = cipher.getAuthTag();

    return Buffer.from(
      JSON.stringify({
        iv: iv.toString("base64"),
        ciphertext: ciphertext.toString("base64"),
        tag: tag.toString("base64"),
      }),
    ).toString("base64");
  }

  static decrypt(key64: string, enc64: string) {
    const key = Buffer.from(key64, "base64");
    const enc = JSON.parse(Buffer.from(enc64, "base64").toString("utf8"));

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(enc.iv, "base64"),
    );

    decipher.setAuthTag(Buffer.from(enc.tag, "base64"));

    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(enc.ciphertext, "base64")),
      decipher.final(),
    ]);

    return plaintext.toString("utf8");
  }
  static genUmk(password: string, password_hash: string) {
    const kek = crypto
      .scryptSync(password, password_hash, 32)
      .toString("base64");
    const umk_key = crypto.randomBytes(32).toString("base64");
    const umk64 = Sec.encrypt(kek, umk_key);
    return umk64;
  }
}
