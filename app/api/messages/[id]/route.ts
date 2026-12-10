import {
  RequestError, checkRateLimit, handleRequest, json, matchesPassword, readJson, validatedPassword, validatedPlacement,
} from "../../../lib/message-request";
import { messageStore } from "../../../lib/message-store";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

function notFound() {
  return new RequestError("이미 사라진 오너먼트예요.", 404);
}

async function readRequest(request: Request, { params }: Context) {
  const id = (await params).id.toLowerCase();
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) throw notFound();
  const body = await readJson(request);
  return { id, body, password: validatedPassword(body.password) };
}

async function readOwnerHash(request: Request, id: string) {
  const store = messageStore();
  const hash = await store.hashFor(id);
  if (!hash) throw notFound();
  await checkRateLimit(request, id);
  return { store, hash };
}

export function PATCH(request: Request, context: Context) {
  return handleRequest(async () => {
    const { id, body, password } = await readRequest(request, context);
    const point = validatedPlacement(body);
    const { store, hash } = await readOwnerHash(request, id);
    if (!await matchesPassword(password, hash)) {
      throw new RequestError("작성자가 정한 비밀번호가 일치하지 않아요.", 403);
    }
    const result = await store.move(id, hash, point);
    if (result === "missing") throw notFound();
    if (result === "conflict") {
      throw new RequestError("다른 오너먼트와 겹쳐요. 트리의 빈 곳을 골라 주세요.", 409);
    }
    return json({ message: result });
  });
}

export function DELETE(request: Request, context: Context) {
  return handleRequest(async () => {
    const { id, password } = await readRequest(request, context);
    const { store, hash } = await readOwnerHash(request, id);
    const adminHash = process.env.CHRISTMAS_ADMIN_PASSWORD_HASH;
    const authorized = await matchesPassword(password, hash)
      || (adminHash && await matchesPassword(password, adminHash));
    if (!authorized) {
      throw new RequestError("삭제 비밀번호가 일치하지 않아요.", 403);
    }
    if (!await store.remove(id, hash)) throw notFound();
    return json({ deleted: true });
  });
}
