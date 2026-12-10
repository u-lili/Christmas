import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import {
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  countCharacters,
  isTreePoint,
  ornamentColors,
  ornamentTypes,
} from "../tree-data";
import { messageStore } from "./message-store";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly headers?: HeadersInit,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers: responseHeaders });
}

export async function handleRequest(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof RequestError) {
      return json({ error: error.message }, error.status, error.headers);
    }
    console.error("White Christmas: message request failed.", error instanceof Error ? error.name : "Unknown error");
    return json({ error: "지금은 트리를 불러오거나 변경할 수 없어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
}

const jsonLimit = 4096;

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const body = request.body;
  if (!body || type !== "application/json") {
    throw new RequestError("JSON 요청이 필요해요.", 415);
  }
  const tooLarge = new RequestError("요청 내용이 너무 길어요.", 413);
  if (Number(request.headers.get("content-length")) > jsonLimit) throw tooLarge;

  const reader = body.getReader();
  const bytes = new Uint8Array(jsonLimit);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > jsonLimit) {
        await reader.cancel();
        throw tooLarge;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new RequestError("요청 형식을 확인해 주세요.", 400);
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError("요청 형식을 확인해 주세요.", 400);
  } finally {
    reader.releaseLock();
  }
}

const hiddenFormatting = /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;

function validatedText(value: unknown, limit: number, label: string, trim: boolean) {
  if (typeof value === "string" && value.length <= limit * 16 && !hiddenFormatting.test(value)) {
    const normalized = (trim ? value.trim() : value).normalize("NFC");
    if (normalized.trim() && countCharacters(normalized) <= limit) return normalized;
  }
  throw new RequestError(`${label}을(를) ${limit}자 이내로 입력해 주세요.`, 400);
}

export function validatedPassword(value: unknown) {
  if (typeof value === "string"
    && value.length >= MIN_PASSWORD_LENGTH
    && value.length <= MAX_PASSWORD_LENGTH
    && countCharacters(value) >= MIN_PASSWORD_LENGTH
    && value.trim()
    && !hiddenFormatting.test(value)) {
    return value;
  }
  throw new RequestError(`비밀번호는 ${MIN_PASSWORD_LENGTH}~${MAX_PASSWORD_LENGTH}자로 입력해 주세요.`, 400);
}

export function validatedPlacement({ x, y }: Record<string, unknown>) {
  if (typeof x !== "number" || typeof y !== "number" || !isTreePoint({ x, y })) {
    throw new RequestError("트리 안에서 오너먼트를 걸 위치를 골라 주세요.", 400);
  }
  return { x, y };
}

export function validatedMessage(body: Record<string, unknown>) {
  const name = validatedText(body.name, MAX_NAME_LENGTH, "이름", true);
  const message = validatedText(body.message, MAX_MESSAGE_LENGTH, "메시지", false);
  const password = validatedPassword(body.password);
  const type = ornamentTypes.find((option) => option.id === body.type)?.id;
  const color = ornamentColors.find((option) => option.id === body.color)?.id;
  if (!type || !color) throw new RequestError("오너먼트 종류와 색상을 선택해 주세요.", 400);

  const { threadColor } = body;
  if (typeof threadColor !== "string" || !/^(#[0-9a-f]{6}|vintage|multi|pastel)$/i.test(threadColor)) {
    throw new RequestError("실 색상을 선택해 주세요.", 400);
  }
  return { name, message, password, type, color, threadColor: threadColor.toLowerCase(), ...validatedPlacement(body) };
}

const hashSize = 32;
const saltSize = 16;
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, hashSize, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(saltSize);
  const key = await derivePassword(password, salt);
  return `scrypt-v1:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function matchesPassword(password: string, stored: string) {
  const [version, saltHex, hashHex] = stored.split(":");
  if (version !== "scrypt-v1" || !/^[a-f\d]{32}$/.test(saltHex) || !/^[a-f\d]{64}$/.test(hashHex)) {
    return false;
  }
  const candidate = await derivePassword(password, Buffer.from(saltHex, "hex"));
  return timingSafeEqual(candidate, Buffer.from(hashHex, "hex"));
}

const limitWindow = 15 * 60 * 1000;

export async function checkRateLimit(request: Request, messageId?: string) {
  // Under Vercel, only platform-provided address headers identify the source.
  const forwarded = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for")
    : null;
  const address = forwarded?.split(",")[0].trim() ?? "";
  const source = createHash("sha256").update(isIP(address) ? address : "local").digest("hex");
  // Deletion and relocation share the existing credential-attempt buckets.
  const keys = messageId ? [
    { id: `delete-source:${source}`, limit: 30 },
    { id: `delete-source-message:${source}:${messageId}`, limit: 5 },
    { id: `delete-message:${messageId}`, limit: 40 },
  ] : [{ id: `create-source:${source}`, limit: 6 }];

  const now = Date.now();
  const limits = await messageStore().rateLimit(keys, now, limitWindow);
  const retryAt = Math.max(0, ...limits.map((entry) => {
    const limit = keys.find(({ id }) => id === entry.id);
    return limit && entry.attempts > limit.limit ? Number(entry.expires_at) : 0;
  }));

  if (retryAt > now) {
    throw new RequestError("시도가 너무 많아요. 잠시 후 다시 시도해 주세요.", 429, {
      "Retry-After": String(Math.ceil((retryAt - now) / 1000)),
    });
  }
}
