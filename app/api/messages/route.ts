import { randomUUID } from "node:crypto";
import {
  RequestError, checkRateLimit, handleRequest, hashPassword, json, readJson, validatedMessage,
} from "../../lib/message-request";
import { messageStore } from "../../lib/message-store";
import type { PublicMessage } from "../../tree-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return handleRequest(async () => json({ messages: await messageStore().list() }));
}

export function POST(request: Request) {
  return handleRequest(async () => {
    const { password, ...values } = validatedMessage(await readJson(request));
    await checkRateLimit(request);
    const message: PublicMessage = { ...values, id: randomUUID(), createdAt: new Date().toISOString() };
    const placed = await messageStore().insert({ ...message, passwordHash: await hashPassword(password) });
    if (!placed) {
      throw new RequestError("다른 오너먼트와 겹쳐요. 트리의 빈 곳을 골라 주세요.", 409);
    }
    return json({ message }, 201);
  });
}
