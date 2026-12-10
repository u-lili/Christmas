import {
  RequestError, checkRateLimit, handleRequest, json, matchesPassword, readJson, validatedPassword,
} from "../../../lib/message-request";
import { messageStore } from "../../../lib/message-store";

export const runtime = "nodejs";

export function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRequest(async () => {
    const id = (await params).id.toLowerCase();
    const notFound = new RequestError("이미 사라진 오너먼트예요.", 404);
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) throw notFound;

    const password = validatedPassword((await readJson(request)).password);
    const store = messageStore();
    const hash = await store.hashFor(id);
    if (!hash) throw notFound;
    await checkRateLimit(request, id);

    const adminHash = process.env.CHRISTMAS_ADMIN_PASSWORD_HASH;
    const authorized = await matchesPassword(password, hash)
      || (adminHash && await matchesPassword(password, adminHash));
    if (!authorized) {
      throw new RequestError("삭제 비밀번호가 일치하지 않아요.", 403);
    }
    if (!await store.remove(id, hash)) throw notFound;
    return json({ deleted: true });
  });
}
